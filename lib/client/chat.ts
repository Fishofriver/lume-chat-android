import type { PluginListenerHandle } from "@capacitor/core";

import { enrichChatMessages } from "@/lib/client/attachments";
import { CLIENT_CONFIG } from "@/lib/client/config";
import { adaptChatHistory } from "@/lib/client/history-adapt";
import { LumeHttp, newRequestId, type NativeStreamResult } from "@/lib/client/http";
import { friendlyNetworkError } from "@/lib/client/errors";
import { resolveModelCapabilities } from "@/lib/client/model-capabilities";
import { resolveChatProvider } from "@/lib/client/providers";
import {
  buildUpstreamBody,
  extractFullText,
  extractFullReasoning,
  extractFullToolCalls,
  extractUpstreamError,
  parseUpstreamDelta,
  publicUpstreamMessage,
  upstreamEndpoint,
  upstreamFetchHeaders,
  type UpstreamMessage,
  type UpstreamTool,
  type UpstreamToolCall,
} from "@/lib/client/upstream";
import type { ApiChatMessage, ChatTiming, ReasoningEffort } from "@/lib/types";

export interface ChatRequest {
  messages: ApiChatMessage[];
  providerId?: string;
  model: string;
  temperature?: number;
  systemPrompt?: string;
  tools?: UpstreamTool[];
  reasoningEffort?: ReasoningEffort;
}

export type ChatStreamResult =
  | {
      ok: true;
      timing: ChatTiming;
      toolCalls?: UpstreamToolCall[];
      finishReason?: string;
    }
  | {
      ok: false;
      error: string;
      cancelled?: boolean;
      code?: "idle_timeout";
      status?: number;
      timing?: ChatTiming;
    };

export interface ChatStreamOptions {
  signal?: AbortSignal;
  onDelta: (text: string) => void;
  onReasoning?: (text: string) => void;
  /** Reset whenever new stream data arrives; expires after this many idle ms. */
  idleTimeoutMs?: number;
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
  return friendlyNetworkError(error);
}

const IMAGE_EXTENSIONS = /\.(?:png|jpe?g|webp|gif|bmp)(?:[?#].*)?$/i;

function messagesHaveImageAttachments(messages: ApiChatMessage[]): boolean {
  return messages.some(
    (message) =>
      message.role === "user" &&
      (message.attachments ?? []).some((attachment) =>
        IMAGE_EXTENSIONS.test(attachment.name || attachment.id),
      ),
  );
}

function isImageRejection(result: Extract<ChatStreamResult, { ok: false }>): boolean {
  if (result.cancelled || result.code === "idle_timeout") return false;
  if (result.timing?.firstDeltaMs != null) return false;
  if (result.status === 400 || result.status === 415 || result.status === 422) {
    return true;
  }
  return /(?:image|图片|视觉|vision|multimodal|media).{0,24}(?:unsupported|not supported|不支持|无法|invalid|格式|failed)|unsupported\s+image|invalid\s+image/i.test(
    result.error || "",
  );
}

/**
 * Sends a chat request through the native LumeHttp streaming bridge and
 * parses upstream SSE deltas directly in the WebView. If the selected model
 * claims vision support but the provider rejects the image, retry once with
 * a text description from a fallback vision model instead of surfacing a
 * misleading "file corrupted" reply.
 */
async function streamChatWithVision(
  request: ChatRequest,
  options: ChatStreamOptions,
): Promise<ChatStreamResult> {
  const first = await streamChatAttempt(request, options, false);
  if (
    first.ok ||
    first.cancelled ||
    first.code === "idle_timeout" ||
    options.signal?.aborted ||
    !messagesHaveImageAttachments(request.messages) ||
    !isImageRejection(first)
  ) {
    return first;
  }
  const model = typeof request.model === "string" ? request.model.trim() : "";
  if (!model) return first;
  let canRetry = false;
  try {
    const resolved = await resolveChatProvider(request.providerId, model);
    const provider = resolved.provider;
    if (provider) {
      const meta = provider.models.find((item) => item.id === model);
      canRetry = resolveModelCapabilities(model, meta?.label, meta?.capabilities).vision;
    }
  } catch {
    canRetry = false;
  }
  if (!canRetry) return first;
  return streamChatAttempt(request, options, true);
}

/**
 * Streams a chat completion and transparently continues when a provider stops
 * because its per-request output limit was reached ("length").
 *
 * There is no fixed app-level output-token cap: partial answers continue from
 * the break point, and when long reasoning consumed the whole first round the
 * unfinished reasoning excerpt is handed back so the model can finish its
 * thought and produce the final answer. The loop ends when the provider stops
 * normally, an error occurs, or the user cancels.
 */
export async function streamChat(
  request: ChatRequest,
  options: ChatStreamOptions,
): Promise<ChatStreamResult> {
  const startedAt = Date.now();
  let firstByteMs: number | null = null;
  let firstDeltaMs: number | null = null;
  const mergeTiming = (timing?: ChatTiming): ChatTiming => {
    if (firstByteMs === null && timing?.firstByteMs != null) {
      firstByteMs = timing.firstByteMs;
    }
    if (firstDeltaMs === null && timing?.firstDeltaMs != null) {
      firstDeltaMs = timing.firstDeltaMs;
    }
    return { firstByteMs, firstDeltaMs, totalMs: Date.now() - startedAt };
  };

  let answer = "";
  let reasoningTail = "";
  let emptyRounds = 0;
  let messages = request.messages;
  for (;;) {
    if (options.signal?.aborted) {
      return {
        ok: false,
        error: "请求已取消。",
        cancelled: true,
        timing: mergeTiming(),
      };
    }
    let roundAnswer = "";
    let roundReasoning = "";
    const roundOptions: ChatStreamOptions = {
      ...options,
      onDelta: (text) => {
        roundAnswer += text;
        options.onDelta(text);
      },
      onReasoning: (text) => {
        roundReasoning += text;
        options.onReasoning?.(text);
      },
    };
    const result = await streamChatWithVision(
      { ...request, messages },
      roundOptions,
    );
    const timing = mergeTiming(result.timing);
    if (!result.ok) return { ...result, timing };
    if (result.toolCalls?.length) return { ...result, timing };
    if (result.finishReason !== "length") return { ...result, timing };

    if (roundAnswer) answer += roundAnswer;
    if (roundReasoning) {
      reasoningTail = (reasoningTail + roundReasoning).slice(-6000);
    }
    if (!roundAnswer && !roundReasoning) {
      emptyRounds += 1;
      if (emptyRounds >= 2) {
        return {
          ok: false,
          error:
            "模型达到单次输出上限后没有继续产生内容，请重试或缩短问题。",
          timing,
        };
      }
    } else {
      emptyRounds = 0;
    }

    if (roundAnswer) {
      const assistantTail =
        answer.length > 10000 ? answer.slice(-10000) : answer;
      messages = [
        ...request.messages,
        { role: "assistant", content: assistantTail },
        {
          role: "user",
          content:
            "请从你刚才中断的地方继续输出，直接补全剩余部分，不要重复已经输出的内容。",
        },
      ];
    } else {
      messages = [
        ...request.messages,
        {
          role: "user",
          content:
            "你上一轮只完成了部分思考就达到了单次输出上限，还没有给出最终回答。请从中断处继续思考，思考完成后直接给出最终回答，不要重复已经思考过的内容。以下是你上一轮未完成的思考片段：\n\n" +
            reasoningTail,
        },
      ];
    }
  }
}

async function streamChatAttempt(
  request: ChatRequest,
  options: ChatStreamOptions,
  forceVisionFallback: boolean,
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
      (message.role !== "user" &&
        message.role !== "assistant" &&
        message.role !== "tool")
    ) {
      return { ok: false, error: "请求参数不正确" };
    }
    const content = typeof message.content === "string" ? message.content : "";
    if (message.role === "tool") {
      const text = content || "(无输出)";
      totalChars += text.length;
      checked.push({
        role: "tool",
        content: text,
        toolCallId: message.toolCallId,
        name: message.name,
      });
      continue;
    }
    const hasAttachments =
      message.role === "user" &&
      Array.isArray(message.attachments) &&
      message.attachments.length > 0;
    const hasToolCalls =
      message.role === "assistant" &&
      Array.isArray(message.toolCalls) &&
      message.toolCalls.length > 0;
    if (!content.trim() && !hasAttachments && !hasToolCalls) {
      return { ok: false, error: "消息不能为空" };
    }
    if (content.length > CLIENT_CONFIG.maxMessageChars) {
      return {
        ok: false,
        error: `单条消息不能超过 ${CLIENT_CONFIG.maxMessageChars} 个字符`,
      };
    }
    totalChars += content.length;
    checked.push({
      role: message.role,
      content,
      attachments: message.attachments,
      toolCalls: message.toolCalls,
    });
  }
  if (totalChars > CLIENT_CONFIG.maxTotalChars) {
    return { ok: false, error: "对话内容过长，请开启新对话或缩短内容" };
  }
  const lastRole = checked[checked.length - 1]?.role;
  if (lastRole !== "user" && lastRole !== "tool") {
    return { ok: false, error: "最后一条消息必须来自用户" };
  }

  const resolved = await resolveChatProvider(request.providerId, model);
  if (!resolved.provider) {
    return {
      ok: false,
      error: resolved.message || "请先在设置里添加服务商和可用模型。",
    };
  }
  const provider = resolved.provider;
  const modelMeta = provider.models.find((item) => item.id === model);
  const capabilities = resolveModelCapabilities(
    model,
    modelMeta?.label,
    modelMeta?.capabilities,
  );

  let messages: UpstreamMessage[];
  try {
    messages = await enrichChatMessages(
      adaptChatHistory(checked, { tools: capabilities.tools }),
      {
        providerId: provider.id,
        model,
        vision: forceVisionFallback ? false : capabilities.vision,
        signal: options.signal,
      },
    );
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
    undefined,
    capabilities.tools ? request.tools : undefined,
    capabilities.reasoning ? request.reasoningEffort : undefined,
  );
  const requestId = newRequestId("chat");
  let buffer = "";
  let raw = "";
  let hadFrame = false;
  let receivedText = false;
  let finishReason = "";
  let streamError = "";
  const toolCallMap = new Map<
    string,
    { id: string; name: string; arguments: string }
  >();
  const startedAt = Date.now();
  let firstByteMs: number | null = null;
  let firstDeltaMs: number | null = null;
  const markDelta = () => {
    if (firstDeltaMs === null) firstDeltaMs = Date.now() - startedAt;
  };
  const currentTiming = (): ChatTiming => ({
    firstByteMs,
    firstDeltaMs,
    totalMs: Date.now() - startedAt,
  });
  const idleTimeoutMs =
    typeof options.idleTimeoutMs === "number" &&
    Number.isFinite(options.idleTimeoutMs) &&
    options.idleTimeoutMs > 0
      ? options.idleTimeoutMs
      : CLIENT_CONFIG.chatIdleTimeoutMs;
  let idleTimer: number | null = null;
  let idleTimedOut = false;
  const cancel = () => {
    void LumeHttp.cancel({ requestId }).catch(() => {
      /* The call may have already settled. */
    });
  };
  const clearIdle = () => {
    if (idleTimer !== null) {
      window.clearTimeout(idleTimer);
      idleTimer = null;
    }
  };
  const armIdle = () => {
    clearIdle();
    idleTimer = window.setTimeout(() => {
      idleTimedOut = true;
      cancel();
    }, idleTimeoutMs);
  };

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
    if (delta.finishReason) finishReason = delta.finishReason;
    if (delta.reasoning) {
      receivedText = true;
      markDelta();
      options.onReasoning?.(delta.reasoning);
    }
    if (delta.text) {
      receivedText = true;
      markDelta();
      options.onDelta(delta.text);
    }
    for (const call of delta.toolCalls ?? []) {
      const key = call.key || "0";
      let entry = toolCallMap.get(key);
      if (!entry) {
        entry = { id: "", name: "", arguments: "" };
        toolCallMap.set(key, entry);
      }
      if (call.id) entry.id = call.id;
      if (call.name) {
        if (!entry.name) entry.name = call.name;
        else if (entry.name !== call.name && !entry.name.endsWith(call.name)) {
          entry.name += call.name;
        }
      }
      if (typeof call.argumentsComplete === "string") {
        entry.arguments = call.argumentsComplete;
      } else if (typeof call.argumentsDelta === "string") {
        entry.arguments += call.argumentsDelta;
      }
      receivedText = true;
      markDelta();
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
      if (firstByteMs === null) firstByteMs = Date.now() - startedAt;
      armIdle();
      consume(event.text);
    });
  } catch {
    return { ok: false, error: "无法开始流式连接，请重试。" };
  }

  const onAbort = () => {
    clearIdle();
    cancel();
  };
  options.signal?.addEventListener("abort", onAbort, { once: true });
  if (options.signal?.aborted) onAbort();
  armIdle();

  let nativeResult: NativeStreamResult | null = null;
  let networkError = "";
  try {
    nativeResult = await LumeHttp.postStream({
      url: upstreamEndpoint(provider.baseUrl, provider.apiStyle),
      headers: upstreamFetchHeaders(provider.apiKey, provider.apiStyle),
      body: JSON.stringify(body),
      requestId,
      // No total-duration cap: a healthy long answer may stream for minutes.
      // The idle watchdog above cancels only when the provider stalls.
      timeoutMs: 0,
    });
  } catch (error) {
    networkError = mapNetworkError(error);
  }
  clearIdle();

  // Let any trailing bridge events arrive before detaching the listener.
  await new Promise((resolve) => setTimeout(resolve, 30));
  if (buffer.trim() && !streamError) {
    if (buffer.includes("data:")) {
      hadFrame = true;
      processFrame(buffer);
    }
  }
  options.signal?.removeEventListener("abort", onAbort);
  try {
    await listener.remove();
  } catch {
    /* Ignore removal failures. */
  }

  if (idleTimedOut) {
    return {
      ok: false,
      error: `模型服务响应超时（超过 ${Math.round(idleTimeoutMs / 1000)} 秒没有收到新内容），请稍后重试。`,
      code: "idle_timeout",
      timing: currentTiming(),
    };
  }
  if (options.signal?.aborted || nativeResult?.cancelled) {
    return {
      ok: false,
      error: "请求已取消。",
      cancelled: true,
      timing: currentTiming(),
    };
  }
  if (networkError) {
    return { ok: false, error: networkError, timing: currentTiming() };
  }
  if (!nativeResult) {
    return {
      ok: false,
      error: "网络请求失败，请稍后重试。",
      timing: currentTiming(),
    };
  }
  if (!nativeResult.ok) {
    if (nativeResult.status) {
      return {
        ok: false,
        error: publicUpstreamMessage(nativeResult.status).message,
        status: nativeResult.status,
        timing: currentTiming(),
      };
    }
    return {
      ok: false,
      error: "无法连接模型服务，请稍后重试。",
      timing: currentTiming(),
    };
  }
  if (streamError) {
    return { ok: false, error: streamError, timing: currentTiming() };
  }

  // Some relays ignore stream:true and return one JSON document.
  if (!hadFrame && !receivedText && toolCallMap.size === 0) {
    const trimmed = raw.trim();
    if (trimmed) {
      try {
        const parsed: unknown = JSON.parse(trimmed);
        if (extractUpstreamError(parsed)) {
          return {
            ok: false,
            error: "模型服务返回错误，请稍后重试。",
            timing: currentTiming(),
          };
        }
        if (parsed && typeof parsed === "object") {
          const choices = (parsed as Record<string, unknown>).choices;
          if (Array.isArray(choices) && choices[0] && typeof choices[0] === "object") {
            const reason = (choices[0] as Record<string, unknown>).finish_reason;
            if (typeof reason === "string") finishReason = reason;
          }
        }
        const reasoning = extractFullReasoning(parsed, provider.apiStyle);
        if (reasoning) {
          receivedText = true;
          markDelta();
          options.onReasoning?.(reasoning);
        }
        const text = extractFullText(parsed, provider.apiStyle);
        if (text) {
          receivedText = true;
          markDelta();
          options.onDelta(text);
        }
        const fullCalls = extractFullToolCalls(parsed, provider.apiStyle);
        for (const call of fullCalls) {
          toolCallMap.set(call.id, {
            id: call.id,
            name: call.name,
            arguments: call.arguments,
          });
        }
      } catch {
        /* Not JSON; fall through to an empty completion. */
      }
    }
  }

  const toolCalls: UpstreamToolCall[] = [];
  for (const [key, call] of toolCallMap) {
    if (!call.name) continue;
    toolCalls.push({
      id: call.id || `call_${key}_${Date.now()}`,
      name: call.name,
      arguments: call.arguments || "{}",
    });
  }
  return {
    ok: true,
    timing: currentTiming(),
    toolCalls,
    ...(finishReason ? { finishReason } : {}),
  };
}
