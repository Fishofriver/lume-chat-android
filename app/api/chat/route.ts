import { serverConfig, type ApiStyle } from "@/lib/server/config";
import {
  apiError,
  checkOrigin,
  getClientIp,
  preflightResponse,
} from "@/lib/server/http";
import { consumeRateLimit } from "@/lib/server/rate-limit";
import {
  buildUpstreamBody,
  extractFullText,
  extractUpstreamError,
  parseUpstreamDelta,
  publicUpstreamMessage,
  sseFrame,
  upstreamEndpoint,
  upstreamFetchHeaders,
} from "@/lib/server/upstream";
import { resolveChatProvider } from "@/lib/server/providers";
import {
  appendFileArtifactInstruction,
  FileBlockStripper,
  generateArtifacts,
} from "@/lib/server/chat-artifacts";
import { parseChatRequest } from "@/lib/server/validation";
import { enrichChatMessages } from "@/lib/server/attachments";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_BODY_BYTES = 1_000_000;

interface FrameBoundary {
  start: number;
  end: number;
}

function findFrameBoundary(buffer: string): FrameBoundary | null {
  const lf = buffer.indexOf("\n\n");
  const crlf = buffer.indexOf("\r\n\r\n");
  if (lf === -1 && crlf === -1) return null;
  if (crlf !== -1 && (lf === -1 || crlf < lf)) {
    return { start: crlf, end: crlf + 4 };
  }
  return { start: lf, end: lf + 2 };
}

interface ParsedFrame {
  texts: string[];
  done: boolean;
  error: string;
}

function parseSseFrame(frame: string, style: ApiStyle): ParsedFrame {
  const result: ParsedFrame = { texts: [], done: false, error: "" };
  const dataLines: string[] = [];
  for (const rawLine of frame.split(/\r?\n/)) {
    if (!rawLine.startsWith("data:")) continue;
    const data = rawLine.slice(5).trimStart();
    if (data) dataLines.push(data);
  }
  if (dataLines.length === 0) return result;

  const payload = dataLines.join("\n").trim();
  if (!payload) return result;
  if (payload === "[DONE]") {
    result.done = true;
    return result;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(payload);
  } catch {
    return result;
  }

  const error = extractUpstreamError(parsed);
  if (error) {
    result.error = error;
    return result;
  }

  const delta = parseUpstreamDelta(parsed, style);
  if (delta.text) result.texts.push(delta.text);
  if (delta.done) result.done = true;
  if (delta.error) result.error = delta.error;
  return result;
}

function sseHeaders(originHeaders: Headers): Headers {
  const headers = new Headers(originHeaders);
  headers.set("Content-Type", "text/event-stream; charset=utf-8");
  headers.set("Cache-Control", "no-cache, no-transform");
  headers.set("Connection", "keep-alive");
  headers.set("X-Accel-Buffering", "no");
  return headers;
}

function immediateStream(
  text: string | null,
  error: string | null,
  fileArtifacts = false,
): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: Record<string, unknown>) => {
        try {
          controller.enqueue(sseFrame(event));
        } catch {
          /* The browser went away. */
        }
      };
      if (error) {
        send({ type: "error", message: error });
        controller.close();
        return;
      }
      const rawText = text || "";
      if (fileArtifacts) {
        const stripper = new FileBlockStripper();
        const visible = stripper.push(rawText) + stripper.finish();
        if (visible) send({ type: "delta", text: visible });
        try {
          const { files, warnings } = await generateArtifacts(rawText);
          for (const file of files) send({ type: "file", file });
          if (warnings.length > 0) {
            send({ type: "delta", text: `\n\n> 文件生成失败：${warnings.join("；")}\n\n` });
          }
        } catch (artifactError) {
          console.error(
            "[api/chat] artifact generation failed:",
            artifactError instanceof Error ? artifactError.message : "unknown",
          );
          send({ type: "delta", text: "\n\n> 文件生成失败。\n\n" });
        }
      } else if (rawText) {
        send({ type: "delta", text: rawText });
      }
      send({ type: "done" });
      controller.close();
    },
  });
}

export async function POST(request: Request) {
  const origin = checkOrigin(request, serverConfig.allowedOrigins);
  if (!origin.allowed) {
    return apiError(403, "origin_not_allowed", "这个来源不能访问该接口。");
  }
  const corsHeaders = origin.headers;

  const contentLength = Number(request.headers.get("content-length") || "0");
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return apiError(413, "payload_too_large", "请求体过大。", corsHeaders);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError(400, "invalid_json", "请求体必须是有效的 JSON。", corsHeaders);
  }

  const validation = parseChatRequest(body, serverConfig);
  if (!validation.ok) {
    return apiError(400, "invalid_request", validation.message, corsHeaders);
  }
  const input = validation.data;

  const resolved = resolveChatProvider(input.providerId, input.model);
  if (!resolved.provider) {
    return apiError(
      400,
      "provider_error",
      resolved.message || "请先在设置里添加服务商和可用模型。",
      corsHeaders,
    );
  }
  const provider = resolved.provider;

  const ip = getClientIp(request);
  const windowMs = serverConfig.rateLimit.windowMs;
  const ipLimit = consumeRateLimit(`chat:ip:${ip}`, serverConfig.rateLimit.ip, windowMs);
  if (!ipLimit.allowed) {
    const headers = new Headers(corsHeaders);
    headers.set("Retry-After", String(ipLimit.retryAfterSeconds));
    return apiError(
      429,
      "rate_limited",
      `请求过于频繁，请在 ${ipLimit.retryAfterSeconds} 秒后重试。`,
      headers,
    );
  }
  const sessionLimit = consumeRateLimit(
    `chat:session:${input.sessionId}`,
    serverConfig.rateLimit.session,
    windowMs,
  );
  if (!sessionLimit.allowed) {
    const headers = new Headers(corsHeaders);
    headers.set("Retry-After", String(sessionLimit.retryAfterSeconds));
    return apiError(
      429,
      "rate_limited",
      `这个会话发送得太频繁，请在 ${sessionLimit.retryAfterSeconds} 秒后重试。`,
      headers,
    );
  }

  let systemPrompt =
    serverConfig.maxSystemPromptChars > 0
      ? (input.systemPrompt?.trim() || serverConfig.defaultSystemPrompt).slice(
          0,
          serverConfig.maxSystemPromptChars,
        )
      : "";
  if (input.fileArtifacts) systemPrompt = appendFileArtifactInstruction(systemPrompt);
  const temperature = input.temperature ?? serverConfig.defaultTemperature;
  const enrichedMessages = await enrichChatMessages(input.messages, {
    providerId: provider.id,
    model: input.model,
    signal: request.signal,
  });
  const upstreamBody = buildUpstreamBody(
    provider.apiStyle,
    input.model,
    enrichedMessages,
    systemPrompt,
    temperature,
    serverConfig.maxOutputTokens,
  );

  const abort = new AbortController();
  let timedOut = false;
  const onClientAbort = () => abort.abort();
  if (request.signal.aborted) abort.abort();
  else request.signal.addEventListener("abort", onClientAbort, { once: true });
  const timeout = setTimeout(() => {
    timedOut = true;
    abort.abort();
  }, serverConfig.upstreamTimeoutMs);

  const cleanup = () => {
    clearTimeout(timeout);
    request.signal.removeEventListener("abort", onClientAbort);
  };

  let upstream: Response;
  try {
    upstream = await fetch(upstreamEndpoint(provider.baseUrl, provider.apiStyle), {
      method: "POST",
      headers: upstreamFetchHeaders(provider.apiKey, provider.apiStyle),
      body: JSON.stringify(upstreamBody),
      signal: abort.signal,
      cache: "no-store",
    });
  } catch (error) {
    cleanup();
    if (request.signal.aborted) {
      return apiError(499, "client_aborted", "请求已取消。", corsHeaders);
    }
    if (timedOut) {
      return apiError(504, "upstream_timeout", "模型服务响应超时，请稍后重试。", corsHeaders);
    }
    console.error(
      "[api/chat] upstream network error",
      error instanceof Error ? error.message : "unknown",
    );
    return apiError(502, "upstream_unreachable", "无法连接模型服务，请稍后重试。", corsHeaders);
  }

  if (!upstream.ok) {
    let detail = "";
    try {
      detail = (await upstream.text()).slice(0, 4000);
    } catch {
      /* Ignore an unreadable upstream error body. */
    }
    cleanup();
    // Never log headers or request bodies; only status and a short provider
    // message for debugging. The browser gets a generic, safe message.
    console.error(
      `[api/chat] upstream HTTP ${upstream.status}${detail ? `: ${detail.replace(/\s+/g, " ").slice(0, 300)}` : ""}`,
    );
    const mapped = publicUpstreamMessage(upstream.status);
    return apiError(mapped.status, "upstream_error", mapped.message, corsHeaders);
  }

  if (!upstream.body) {
    cleanup();
    return apiError(502, "upstream_empty", "模型服务没有返回内容。", corsHeaders);
  }

  const contentType = (upstream.headers.get("content-type") || "").toLowerCase();

  // Some relays ignore stream:true and return one JSON document. Convert it
  // into our own SSE stream so the browser sees one consistent protocol.
  if (!contentType.includes("text/event-stream")) {
    let text = "";
    try {
      const raw = await upstream.text();
      const parsed: unknown = JSON.parse(raw);
      text = extractFullText(parsed, provider.apiStyle);
    } catch {
      text = "";
    }
    cleanup();
    if (!text) {
      return apiError(502, "upstream_bad_response", "模型服务返回了无法识别的响应。", corsHeaders);
    }
    return new Response(immediateStream(text, null, Boolean(input.fileArtifacts)), {
      status: 200,
      headers: sseHeaders(corsHeaders),
    });
  }

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
      let finished = false;
      let failed = false;
      let rawText = "";
      const stripper = input.fileArtifacts ? new FileBlockStripper() : null;
      const send = (event: Record<string, unknown>) => {
        try {
          controller.enqueue(sseFrame(event));
        } catch {
          /* The browser went away. */
        }
      };
      const sendText = (text: string) => {
        if (!text) return;
        rawText += text;
        const visible = stripper ? stripper.push(text) : text;
        if (visible) send({ type: "delta", text: visible });
      };

      try {
        reader = upstream.body!.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        while (!finished) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let boundary: FrameBoundary | null;
          while ((boundary = findFrameBoundary(buffer))) {
            const frame = buffer.slice(0, boundary.start);
            buffer = buffer.slice(boundary.end);
            const parsed = parseSseFrame(frame, provider.apiStyle);
            for (const text of parsed.texts) sendText(text);
            if (parsed.error) {
              console.error(
                "[api/chat] upstream stream error",
                parsed.error.replace(/\s+/g, " ").slice(0, 300),
              );
              send({ type: "error", message: "模型服务返回错误，请稍后重试。" });
              failed = true;
              finished = true;
              break;
            }
            if (parsed.done) {
              finished = true;
              break;
            }
          }
        }
        if (!finished && buffer.trim()) {
          const parsed = parseSseFrame(buffer, provider.apiStyle);
          for (const text of parsed.texts) sendText(text);
          if (parsed.error) {
            send({ type: "error", message: "模型服务返回错误，请稍后重试。" });
            failed = true;
          }
        }
        if (!failed) {
          const tail = stripper?.finish();
          if (tail) send({ type: "delta", text: tail });
          if (input.fileArtifacts && !request.signal.aborted) {
            try {
              const { files, warnings } = await generateArtifacts(rawText);
              for (const file of files) send({ type: "file", file });
              if (warnings.length > 0) {
                send({
                  type: "delta",
                  text: `\n\n> 文件生成失败：${warnings.join("；")}\n\n`,
                });
              }
            } catch (artifactError) {
              console.error(
                "[api/chat] artifact generation failed:",
                artifactError instanceof Error ? artifactError.message : "unknown",
              );
              send({ type: "delta", text: "\n\n> 文件生成失败。\n\n" });
            }
          }
          if (!request.signal.aborted) send({ type: "done" });
        }
        try {
          controller.close();
        } catch {
          /* Already closed. */
        }
      } catch (error) {
        if (request.signal.aborted) {
          try {
            controller.close();
          } catch {
            /* Ignore. */
          }
        } else {
          const message = timedOut
            ? "模型服务响应超时，请稍后重试。"
            : "连接模型服务时出错，请稍后重试。";
          console.error(
            "[api/chat] upstream stream read error",
            error instanceof Error ? error.message : "unknown",
          );
          send({ type: "error", message });
          try {
            controller.close();
          } catch {
            /* Ignore. */
          }
        }
      } finally {
        cleanup();
        try {
          reader?.releaseLock();
        } catch {
          /* Ignore. */
        }
        // Release the upstream connection promptly after a completed stream.
        abort.abort();
      }
    },
    cancel() {
      abort.abort();
      cleanup();
    },
  });

  return new Response(stream, { status: 200, headers: sseHeaders(corsHeaders) });
}

export async function OPTIONS(request: Request) {
  return preflightResponse(request, serverConfig.allowedOrigins);
}
