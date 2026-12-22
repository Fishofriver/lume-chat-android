import { toApiMessages } from "@/lib/client/storage";
import type { ApiChatMessage, Conversation } from "@/lib/types";

export const DEFAULT_CONTEXT_WINDOW_TOKENS = 128000;
export const MIN_CONTEXT_WINDOW_TOKENS = 4096;
export const MAX_CONTEXT_WINDOW_TOKENS = 2000000;
export const CONTEXT_WINDOW_OPTIONS = [
  8192, 32768, 65536, 128000, 200000, 1000000,
] as const;
export const COMPACT_TRIGGER_RATIO = 0.75;
export const COMPACT_KEEP_MESSAGES = 6;
export const COMPACT_MIN_MESSAGES = 10;

export function normalizeContextWindow(value?: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return DEFAULT_CONTEXT_WINDOW_TOKENS;
  }
  return Math.min(
    MAX_CONTEXT_WINDOW_TOKENS,
    Math.max(MIN_CONTEXT_WINDOW_TOKENS, Math.round(value)),
  );
}

/**
 * Rough token estimate used only for UI hints and context budgeting. CJK
 * characters are estimated at ~1 token each, other text at ~4 chars/token.
 */
export function estimateTextTokens(text: string): number {
  if (!text) return 0;
  let cjk = 0;
  let other = 0;
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (
      (code >= 0x2e80 && code <= 0x9fff) ||
      (code >= 0xac00 && code <= 0xd7af) ||
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0xfe30 && code <= 0xfe4f) ||
      (code >= 0xff00 && code <= 0xffef) ||
      (code >= 0x20000 && code <= 0x2fa1f)
    ) {
      cjk += 1;
    } else {
      other += 1;
    }
  }
  return Math.ceil(cjk + other / 4);
}

export function estimateApiMessageTokens(message: ApiChatMessage): number {
  let tokens = 4 + estimateTextTokens(message.content ?? "");
  for (const call of message.toolCalls ?? []) {
    tokens += 8 + estimateTextTokens(call.name) + estimateTextTokens(call.arguments);
  }
  if (message.role === "tool" && message.name) {
    tokens += 4 + estimateTextTokens(message.name);
  }
  return tokens;
}

export function estimateMessagesTokens(messages: ApiChatMessage[]): number {
  let total = 0;
  for (const message of messages) total += estimateApiMessageTokens(message);
  return total;
}

const messageTokens = new WeakMap<Conversation["messages"][number], number>();

export function estimateConversationTokens(conversation: Conversation): number {
  const start = Math.min(conversation.messages.length, conversation.compactedCount ?? 0);
  let total = estimateTextTokens(conversation.summary ?? "");
  for (let index = start; index < conversation.messages.length; index++) {
    const message = conversation.messages[index];
    let tokens = messageTokens.get(message);
    if (tokens === undefined) {
      tokens = estimateMessagesTokens(toApiMessages([message]));
      messageTokens.set(message, tokens);
    }
    total += tokens;
  }
  return total;
}

export interface ContextUsage {
  usedTokens: number;
  windowTokens: number;
  percent: number;
}

export function computeContextUsage(
  usedTokens: number,
  windowTokens: number,
): ContextUsage {
  const window = normalizeContextWindow(windowTokens);
  return {
    usedTokens,
    windowTokens: window,
    percent: Math.min(100, Math.max(0, (usedTokens / window) * 100)),
  };
}

export interface TrimHistoryOptions {
  maxCount?: number;
  maxChars?: number;
  /** Space reserved for the model reply inside the context window. */
  reserveTokens?: number;
}

export interface TrimHistoryResult {
  messages: ApiChatMessage[];
  truncated: boolean;
  estimatedTokens: number;
}

function alignToUserStart(messages: ApiChatMessage[], start: number): number {
  let userStart = start;
  while (userStart < messages.length && messages[userStart].role !== "user") {
    userStart += 1;
  }
  if (userStart < messages.length) return userStart;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index].role === "user") return index;
  }
  return start;
}

/**
 * Keeps the newest history inside the context-window budget (plus legacy
 * count/char caps), aligning the cut to a user message so assistant tool
 * calls and their tool results stay paired.
 */
export function trimHistoryForWindow(
  messages: ApiChatMessage[],
  windowTokens: number,
  options: TrimHistoryOptions = {},
): TrimHistoryResult {
  const maxCount = options.maxCount ?? 160;
  const maxChars = options.maxChars ?? 150000;
  const window = normalizeContextWindow(windowTokens);
  const budget = Math.max(1024, window - (options.reserveTokens ?? 2048));

  let start = messages.length;
  let chars = 0;
  let tokens = 0;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    const length = message.content?.length ?? 0;
    const nextTokens = estimateApiMessageTokens(message);
    const isNewest = index === messages.length - 1;
    if (
      !isNewest &&
      (messages.length - index > maxCount ||
        chars + length > maxChars ||
        tokens + nextTokens > budget)
    ) {
      break;
    }
    chars += length;
    tokens += nextTokens;
    start = index;
  }

  const aligned = alignToUserStart(messages, start);
  const trimmed = messages.slice(aligned);
  const estimatedTokens = estimateMessagesTokens(trimmed);
  return {
    messages: trimmed,
    truncated: aligned > 0,
    estimatedTokens,
  };
}

export function formatTokenCount(tokens: number): string {
  if (tokens >= 1000000) return `${(tokens / 1000000).toFixed(1)}M`;
  if (tokens >= 10000) return `${Math.round(tokens / 1000)}k`;
  if (tokens >= 1000) return `${(tokens / 1000).toFixed(1)}k`;
  return String(Math.max(0, Math.round(tokens)));
}

export function buildCompactionTranscript(
  messages: import("@/lib/types").ChatMessage[],
  limit = 24000,
): string {
  const parts: string[] = [];
  for (const message of messages) {
    const label = message.role === "user" ? "用户" : "助手";
    const content = message.content.trim();
    if (!content) continue;
    const attachments =
      message.attachments && message.attachments.length > 0
        ? `（附件：${message.attachments.map((file) => file.name).join("、")}）`
        : "";
    parts.push(`${label}：${content}${attachments}`);
  }
  let text = parts.join("\n\n");
  if (text.length > limit) {
    text = `${text.slice(0, Math.floor(limit * 0.4))}\n…（中间省略）…\n${text.slice(-Math.floor(limit * 0.4))}`;
  }
  return text;
}
