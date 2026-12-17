import type { PluginListenerHandle } from "@capacitor/core";

import { enrichChatMessages } from "@/lib/client/attachments";
import { CLIENT_CONFIG } from "@/lib/client/config";
import { LumeHttp, newRequestId, type NativeStreamResult } from "@/lib/client/http";
import { resolveChatProvider } from "@/lib/client/providers";
import {
  buildUpstreamBody,
  extractFullText,
  extractUpstreamError,
  parseUpstreamDelta,
  publicUpstreamMessage,
  upstreamEndpoint,
  upstreamFetchHeaders,
  type UpstreamMessage,
} from "@/lib/client/upstream";
import type { ApiChatMessage } from "@/lib/types";

export interface ChatRequest {
  messages: ApiChatMessage[];
  providerId?: string;
  model: string;
  temperature?: number;
  systemPrompt?: string;
}

export type ChatStreamResult =
  | { ok: true }
  | { ok: false; error: string; cancelled?: boolean };

export interface ChatStreamOptions {
  signal?: AbortSignal;
  onDelta: (text: string) => void;
}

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

function mapNetworkError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error ?? "");
  if (/timeout|timed out/i.test(message)) {
    return "模型服务响应超时，请稍后重试。";
  }
  if (/SSL|Certificate|Handshake/i.test(message)) {
    return "无法建立安全连接，请检查网络环境或证书。";
  }
  if (
    /UnknownHost|ConnectException|Failed to connect|No route|Unable to resolve host|Network is unreachable/i.test(
      message,
    )
  ) {
    return "无法连接模型服务，请检查网络后重试。";
  }
  return "网络请求失败，请稍后重试。";
}

/**
 * Sends a chat request through the native LumeHttp streaming bridge and
 * parses upstream SSE deltas directly in the WebView. This is the on-device
 * client-side chat transport.
 */
export async function streamChat(
  request: ChatRequest,
  options: ChatStreamOptions,
): Promise<ChatStreamResult> {
  if (options.signal?.aborted) {
    return { ok: false, error: "请求已取消。", cancelled: true };
  }

  const model = typeof request.model === "string" ? request.model.trim() : "";
  if (!model) return { ok: false, error: "请选择模型" };
  if (!Array.isArray(request.messages) || request.messages.length === 0) {
    return { ok: false, error: "至少需要一条消息" };
  }
  if (request.messages.length > CLIENT_CONFIG.maxMessages) {
    return {
      ok: false,
      error: `消息数量超过限制（最多 ${CLIENT_CONFIG.maxMessages} 条）`,
    };
  }

  const checked: ApiChatMessage[] = [];
  let totalChars = 0;
  for (const message of request.messages) {
    if (
      !message ||
      (message.role !== "user" && message.role !== "assistant")
    ) {
      return { ok: false, error: "请求参数不正确" };
    }
    const content = typeof message.content === "string" ? message.content : "";
    const hasAttachments =
      message.role === "user" &&
      Array.isArray(message.attachments) &&
      message.attachments.length > 0;
    if (!content.trim() && !hasAttachments) {
      return { ok: false, error: "消息不能为空" };
    }
    if (content.length > CLIENT_CONFIG.maxMessageChars) {
      return {
        ok: false,
        error: `单条消息不能超过 ${CLIENT_CONFIG.maxMessageChars} 个字符`,
      };
    }
    totalChars += content.length;
    checked.push({ role: message.role, content, attachments: message.attachments });
  }
  if (totalChars > CLIENT_CONFIG.maxTotalChars) {
    return { ok: false, error: "对话内容过长，请开启新对话或缩短内容" };
  }
  if (checked[checked.length - 1]?.role !== "user") {
    return { ok: false, error: "最后一条消息必须来自用户" };
  }

  let messages: UpstreamMessage[];
  try {
    messages = await enrichChatMessages(checked, {
      providerId: request.providerId,
      model,
      signal: options.signal,
    });
  } catch (error) {
    if (options.signal?.aborted) {
      return { ok: false, error: "请求已取消。", cancelled: true };
    }
    return {
      ok: false,
      error:
        error instanceof Error ? error.message : "附件处理失败，请稍后重试。",
    };
  }

  const resolved = await resolveChatProvider(request.providerId, model);
  if (!resolved.provider) {
    return {
      ok: false,
      error: resolved.message || "请先在设置里添加服务商和可用模型。",
    };
  }
  const provider = resolved.provider;

  const temperature =
    typeof request.temperature === "number" &&
    Number.isFinite(request.temperature) &&
    request.temperature >= 0 &&
    request.temperature <= 2
      ? request.temperature
      : CLIENT_CONFIG.defaultTemperature;
  const systemPrompt = (
    request.systemPrompt?.trim() || CLIENT_CONFIG.defaultSystemPrompt
  ).slice(0, CLIENT_CONFIG.maxSystemPromptChars);

  const body = buildUpstreamBody(
    provider.apiStyle,
    model,
    messages,
    systemPrompt,
    temperature,
    CLIENT_CONFIG.maxOutputTokens,
  );
  const requestId = newRequestId("chat");
  let buffer = "";
  let raw = "";
  let hadFrame = false;
  let receivedText = false;
  let streamError = "";

  function processFrame(frame: string): void {
    const dataLines: string[] = [];
    for (const line of frame.split(/\r?\n/)) {
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trimStart();
      if (data) dataLines.push(data);
    }
    if (dataLines.length === 0) return;
    const payload = dataLines.join("\n").trim();
    if (!payload) return;
    if (payload === "[DONE]") return;

    let parsed: unknown;
    try {
      parsed = JSON.parse(payload);
    } catch {
      return;
    }
    if (extractUpstreamError(parsed)) {
      streamError = "模型服务返回错误，请稍后重试。";
      return;
    }
    const delta = parseUpstreamDelta(parsed, provider.apiStyle);
    if (delta.error) {
      streamError = "模型服务返回错误，请稍后重试。";
      return;
    }
    if (delta.text) {
      receivedText = true;
      options.onDelta(delta.text);
    }
  }

  function consume(text: string): void {
    raw += text;
    buffer += text;
    let boundary: FrameBoundary | null;
    while ((boundary = findFrameBoundary(buffer))) {
      const frame = buffer.slice(0, boundary.start);
      buffer = buffer.slice(boundary.end);
      hadFrame = true;
      processFrame(frame);
      if (streamError) break;
    }
  }

  let listener: PluginListenerHandle | undefined;
  try {
    listener = await LumeHttp.addListener("streamChunk", (event) => {
      if (event.requestId !== requestId) return;
      consume(event.text);
    });
  } catch {
    return { ok: false, error: "无法开始流式连接，请重试。" };
  }

  const cancel = () => {
    void LumeHttp.cancel({ requestId }).catch(() => {
      /* The call may have already settled. */
    });
  };
  options.signal?.addEventListener("abort", cancel, { once: true });

  let nativeResult: NativeStreamResult | null = null;
  let networkError = "";
  try {
    nativeResult = await LumeHttp.postStream({
      url: upstreamEndpoint(provider.baseUrl, provider.apiStyle),
      headers: upstreamFetchHeaders(provider.apiKey, provider.apiStyle),
      body: JSON.stringify(body),
      requestId,
      timeoutMs: CLIENT_CONFIG.upstreamTimeoutMs,
    });
  } catch (error) {
    networkError = mapNetworkError(error);
  }

  // Let any trailing bridge events arrive before detaching the listener.
  await new Promise((resolve) => setTimeout(resolve, 30));
  if (buffer.trim() && !streamError) {
    if (buffer.includes("data:")) {
      hadFrame = true;
      processFrame(buffer);
    }
  }
  options.signal?.removeEventListener("abort", cancel);
  try {
    await listener.remove();
  } catch {
    /* Ignore removal failures. */
  }

  if (options.signal?.aborted || nativeResult?.cancelled) {
    return { ok: false, error: "请求已取消。", cancelled: true };
  }
  if (networkError) return { ok: false, error: networkError };
  if (!nativeResult) return { ok: false, error: "网络请求失败，请稍后重试。" };
  if (!nativeResult.ok) {
    if (nativeResult.status) {
      return {
        ok: false,
        error: publicUpstreamMessage(nativeResult.status).message,
      };
    }
    return { ok: false, error: "无法连接模型服务，请稍后重试。" };
  }
  if (streamError) return { ok: false, error: streamError };

  // Some relays ignore stream:true and return one JSON document.
  if (!hadFrame && !receivedText) {
    const trimmed = raw.trim();
    if (trimmed) {
      try {
        const parsed: unknown = JSON.parse(trimmed);
        if (extractUpstreamError(parsed)) {
          return { ok: false, error: "模型服务返回错误，请稍后重试。" };
        }
        const text = extractFullText(parsed, provider.apiStyle);
        if (text) {
          receivedText = true;
          options.onDelta(text);
        }
      } catch {
        /* Not JSON; fall through to an empty completion. */
      }
    }
  }

  return { ok: true };
}
