import type { ProviderApiStyle } from "@/lib/types";

export type ApiStyle = ProviderApiStyle;

export interface UpstreamImage {
  mime: string;
  base64: string;
}

export interface UpstreamMessage {
  role: "user" | "assistant";
  content: string;
  images?: UpstreamImage[];
}

export function upstreamEndpoint(baseUrl: string, style: ApiStyle): string {
  if (style === "responses") return `${baseUrl}/responses`;
  if (style === "messages") return `${baseUrl}/messages`;
  return `${baseUrl}/chat/completions`;
}

type AnthropicBlock =
  | { type: "text"; text: string }
  | {
      type: "image";
      source: { type: "base64"; media_type: string; data: string };
    };

function normalizeAnthropicMessages(
  messages: UpstreamMessage[],
): Array<{ role: "user" | "assistant"; content: AnthropicBlock[] }> {
  const out: Array<{ role: "user" | "assistant"; content: AnthropicBlock[] }> = [];
  for (const message of messages) {
    if (!message.content && !message.images?.length) continue;
    if (out.length === 0 && message.role !== "user") continue;
    const blocks: AnthropicBlock[] = [];
    if (message.content) blocks.push({ type: "text", text: message.content });
    for (const image of message.images ?? []) {
      blocks.push({
        type: "image",
        source: { type: "base64", media_type: image.mime, data: image.base64 },
      });
    }
    const last = out[out.length - 1];
    if (last && last.role === message.role) {
      last.content.push(...blocks);
    } else {
      out.push({ role: message.role, content: blocks });
    }
  }
  return out;
}

function openAIContent(message: UpstreamMessage): unknown {
  if (!message.images?.length) return message.content;
  return [
    ...(message.content ? [{ type: "text", text: message.content }] : []),
    ...message.images.map((image) => ({
      type: "image_url",
      image_url: { url: `data:${image.mime};base64,${image.base64}` },
    })),
  ];
}

function responsesInput(messages: UpstreamMessage[]): unknown[] {
  return messages.map((message) => {
    if (!message.images?.length) return { role: message.role, content: message.content };
    return {
      role: message.role,
      content: [
        ...(message.content ? [{ type: "input_text", text: message.content }] : []),
        ...message.images.map((image) => ({
          type: "input_image",
          image_url: `data:${image.mime};base64,${image.base64}`,
        })),
      ],
    };
  });
}

export function buildUpstreamBody(
  style: ApiStyle,
  model: string,
  messages: UpstreamMessage[],
  systemPrompt: string,
  temperature: number,
  maxOutputTokens: number,
): Record<string, unknown> {
  if (style === "messages") {
    return {
      model,
      max_tokens: maxOutputTokens,
      ...(systemPrompt ? { system: systemPrompt } : {}),
      messages: normalizeAnthropicMessages(messages),
      stream: true,
      temperature,
    };
  }
  if (style === "responses") {
    return {
      model,
      instructions: systemPrompt,
      input: responsesInput(messages),
      stream: true,
      temperature,
      max_output_tokens: maxOutputTokens,
    };
  }
  return {
    model,
    messages: [
      ...(systemPrompt ? [{ role: "system" as const, content: systemPrompt }] : []),
      ...messages.map((message) => ({
        role: message.role,
        content: openAIContent(message),
      })),
    ],
    stream: true,
    temperature,
    max_tokens: maxOutputTokens,
  };
}

export interface UpstreamDelta {
  text: string;
  reasoning: string;
  done: boolean;
  error: string;
}

function emptyDelta(): UpstreamDelta {
  return { text: "", reasoning: "", done: false, error: "" };
}

/** Pull reasoning/thinking text from the common provider field names. */
function reasoningFrom(value: unknown): string {
  if (!value || typeof value !== "object") return "";
  const obj = value as Record<string, unknown>;
  for (const key of ["reasoning_content", "reasoning", "thinking"]) {
    const raw = obj[key];
    if (typeof raw === "string" && raw) return raw;
    if (raw && typeof raw === "object") {
      const nested = raw as Record<string, unknown>;
      if (typeof nested.text === "string") return nested.text;
      if (typeof nested.thinking === "string") return nested.thinking;
    }
  }
  return "";
}

function contentToText(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    return value
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part === "object") {
          const item = part as Record<string, unknown>;
          if (typeof item.text === "string") return item.text;
        }
        return "";
      })
      .join("");
  }
  return "";
}

export function extractUpstreamError(value: unknown): string {
  if (!value || typeof value !== "object") return "";
  const obj = value as Record<string, unknown>;
  const direct = obj.error;
  if (typeof direct === "string") return direct.slice(0, 500);
  if (direct && typeof direct === "object") {
    const nested = direct as Record<string, unknown>;
    if (typeof nested.message === "string") return nested.message.slice(0, 500);
    if (typeof nested.code === "string") return nested.code.slice(0, 500);
  }
  const response = obj.response;
  if (response && typeof response === "object") {
    const nestedResponse = response as Record<string, unknown>;
    const failed = nestedResponse.error;
    if (failed && typeof failed === "object") {
      const message = (failed as Record<string, unknown>).message;
      if (typeof message === "string") return message.slice(0, 500);
    }
  }
  if (obj.type === "error" && typeof obj.message === "string") {
    return obj.message.slice(0, 500);
  }
  return "";
}

/** Parse one SSE data object from an upstream stream. */
export function parseUpstreamDelta(value: unknown, style: ApiStyle): UpstreamDelta {
  if (!value || typeof value !== "object") return emptyDelta();
  const obj = value as Record<string, unknown>;
  const error = extractUpstreamError(obj);
  if (error) return { text: "", reasoning: "", done: false, error };

  if (style === "messages") {
    if (obj.type === "content_block_delta") {
      const delta = obj.delta;
      if (
        delta &&
        typeof delta === "object"
      ) {
        const block = delta as Record<string, unknown>;
        if (block.type === "text_delta" && typeof block.text === "string") {
          return { text: block.text, reasoning: "", done: false, error: "" };
        }
        if (block.type === "thinking_delta" && typeof block.thinking === "string") {
          return { text: "", reasoning: block.thinking, done: false, error: "" };
        }
        if (typeof block.thinking === "string" && block.thinking) {
          return { text: "", reasoning: block.thinking, done: false, error: "" };
        }
      }
    }
    if (obj.type === "message_stop") {
      return { text: "", reasoning: "", done: true, error: "" };
    }
    return emptyDelta();
  }

  if (style === "responses") {
    if (obj.type === "response.output_text.delta" && typeof obj.delta === "string") {
      return { text: obj.delta, reasoning: "", done: false, error: "" };
    }
    if (
      typeof obj.type === "string" &&
      /reasoning/i.test(obj.type) &&
      obj.type.endsWith(".delta")
    ) {
      const reasoning =
        typeof obj.delta === "string" ? obj.delta : reasoningFrom(obj.delta);
      if (reasoning) {
        return { text: "", reasoning, done: false, error: "" };
      }
    }
    if (obj.type === "response.completed") {
      return { text: "", reasoning: "", done: true, error: "" };
    }
    return emptyDelta();
  }

  const choices = obj.choices;
  if (!Array.isArray(choices) || choices.length === 0) {
    return emptyDelta();
  }
  const choice = choices[0] as Record<string, unknown>;
  const delta = choice.delta as Record<string, unknown> | undefined;
  const message =
    choice.message && typeof choice.message === "object"
      ? (choice.message as Record<string, unknown>)
      : undefined;
  return {
    text: contentToText(delta?.content ?? message?.content),
    reasoning:
      reasoningFrom(delta) || reasoningFrom(message) || reasoningFrom(obj),
    done: false,
    error: "",
  };
}

/** Extract text from a non-streamed response body (some relays ignore stream:true). */
export function extractFullText(value: unknown, style: ApiStyle): string {
  if (!value || typeof value !== "object") return "";
  const obj = value as Record<string, unknown>;

  if (style === "messages") {
    if (Array.isArray(obj.content)) {
      return contentToText(obj.content);
    }
    return "";
  }

  if (style === "responses") {
    if (typeof obj.output_text === "string") return obj.output_text;
    const output = obj.output;
    if (Array.isArray(output)) {
      const parts: string[] = [];
      for (const item of output) {
        if (!item || typeof item !== "object") continue;
        const record = item as Record<string, unknown>;
        if (record.type === "reasoning") continue;
        const content = record.content;
        if (Array.isArray(content)) {
          for (const part of content) {
            if (
              part &&
              typeof part === "object" &&
              typeof (part as Record<string, unknown>).text === "string"
            ) {
              parts.push((part as Record<string, unknown>).text as string);
            }
          }
        }
      }
      return parts.join("");
    }
    return "";
  }

  const choices = obj.choices;
  if (Array.isArray(choices) && choices[0] && typeof choices[0] === "object") {
    const message = (choices[0] as Record<string, unknown>).message;
    if (message && typeof message === "object") {
      return contentToText((message as Record<string, unknown>).content);
    }
  }
  return "";
}

/** Extract reasoning/thinking text from a non-streamed response body. */
export function extractFullReasoning(value: unknown, style: ApiStyle): string {
  if (!value || typeof value !== "object") return "";
  const obj = value as Record<string, unknown>;

  if (style === "messages") {
    if (!Array.isArray(obj.content)) return "";
    const parts: string[] = [];
    for (const block of obj.content) {
      if (!block || typeof block !== "object") continue;
      const record = block as Record<string, unknown>;
      if (typeof record.thinking === "string" && record.thinking) {
        parts.push(record.thinking);
      } else if (
        (record.type === "reasoning" || record.type === "thinking") &&
        typeof record.text === "string" &&
        record.text
      ) {
        parts.push(record.text);
      }
    }
    return parts.join("");
  }

  if (style === "responses") {
    const output = obj.output;
    if (!Array.isArray(output)) return "";
    const parts: string[] = [];
    for (const item of output) {
      if (!item || typeof item !== "object") continue;
      const record = item as Record<string, unknown>;
      if (record.type !== "reasoning") continue;
      const blocks = Array.isArray(record.summary)
        ? record.summary
        : Array.isArray(record.content)
          ? record.content
          : [];
      for (const block of blocks) {
        if (!block || typeof block !== "object") continue;
        const entry = block as Record<string, unknown>;
        if (typeof entry.text === "string") parts.push(entry.text);
        else if (typeof entry.thinking === "string") parts.push(entry.thinking);
      }
    }
    return parts.join("");
  }

  const choices = obj.choices;
  if (Array.isArray(choices) && choices[0] && typeof choices[0] === "object") {
    const choice = choices[0] as Record<string, unknown>;
    return reasoningFrom(choice.message) || reasoningFrom(choice) || reasoningFrom(obj);
  }
  return reasoningFrom(obj);
}

export function publicUpstreamMessage(status: number): {
  status: number;
  message: string;
} {
  if (status === 401 || status === 403) {
    return { status: 502, message: "服务商鉴权失败，请检查服务商设置中的 API Key 和地址。" };
  }
  if (status === 429) {
    return { status: 429, message: "模型服务当前繁忙，请稍后重试。" };
  }
  if (status === 400 || status === 422) {
    return { status: 400, message: "模型服务拒绝了本次请求，请检查模型参数或输入内容。" };
  }
  if (status === 404) {
    return { status: 404, message: "模型服务找不到配置的接口，请检查服务端地址和 API 风格。" };
  }
  return { status: 502, message: "模型服务暂时不可用，请稍后重试。" };
}

export function providerAuthHeaders(
  apiKey: string,
  style: ApiStyle,
): Record<string, string> {
  const headers: Record<string, string> = {};
  if (style === "messages") {
    if (apiKey) headers["x-api-key"] = apiKey;
    headers["anthropic-version"] = "2023-06-01";
  } else if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }
  return headers;
}

export function upstreamFetchHeaders(
  apiKey: string,
  style: ApiStyle,
): Record<string, string> {
  return {
    ...providerAuthHeaders(apiKey, style),
    "Content-Type": "application/json",
    Accept: "text/event-stream",
    "User-Agent": "lume-chat/1.0",
  };
}
