import type { ApiChatMessage } from "@/lib/types";

export interface HistoryCapabilities {
  tools: boolean;
}

const MAX_TOOL_ARGS_CHARS = 1200;
const MAX_TOOL_RESULT_CHARS = 2400;

function clip(value: string, limit: number): string {
  const text = value.length > limit ? `${value.slice(0, limit)}…` : value;
  return text.trim() || "(空)";
}

function plainAssistantContent(message: ApiChatMessage): string {
  const parts: string[] = [];
  const body = message.content.trim();
  if (body) parts.push(body);
  for (const call of message.toolCalls ?? []) {
    parts.push(
      `（此前调用过工具：${call.name}(${clip(call.arguments, MAX_TOOL_ARGS_CHARS)})）`,
    );
  }
  return parts.join("\n");
}

/**
 * Target models without native tool support cannot receive `tool_calls` or
 * `role: "tool"` history. Flatten tool interactions into plain assistant text
 * so the conversation remains understandable and valid for all protocols.
 */
export function adaptChatHistory(
  messages: ApiChatMessage[],
  capabilities: HistoryCapabilities,
): ApiChatMessage[] {
  if (capabilities.tools) return messages;

  const out: ApiChatMessage[] = [];
  let owner: ApiChatMessage | null = null;
  let pending = new Set<string>();

  for (const message of messages) {
    if (message.role === "assistant" && message.toolCalls?.length) {
      const content = plainAssistantContent(message);
      owner = {
        role: "assistant",
        content,
      };
      pending = new Set(message.toolCalls.map((call) => call.id));
      out.push(owner);
      continue;
    }
    if (message.role === "tool") {
      const label = message.name || message.toolCallId || "tool";
      const resultText = clip(message.content, MAX_TOOL_RESULT_CHARS);
      if (owner) {
        owner.content = `${owner.content}\n（工具 ${label} 返回：${resultText}）`;
        if (message.toolCallId) pending.delete(message.toolCallId);
        if (pending.size === 0) owner = null;
      } else {
        out.push({
          role: "user",
          content: `（历史工具 ${label} 返回：${resultText}）`,
        });
      }
      continue;
    }
    out.push(message);
  }
  return out;
}
