import type { AnthropicThinkingBlock, ModelCapabilities, ProviderApiStyle, ReasoningEffort, ResponsesReasoningItem } from "@/lib/types";
import { friendlyHttpError } from "@/lib/client/errors";
import { resolveReasoningProfile } from "@/lib/reasoning";

export type ApiStyle = ProviderApiStyle;

export interface UpstreamImage {
  mime: string;
  base64: string;
}

export interface UpstreamMessage {
  role: "user" | "assistant" | "tool";
  content: string;
  images?: UpstreamImage[];
  toolCalls?: UpstreamToolCall[];
  anthropicThinking?: AnthropicThinkingBlock[];
  responsesReasoning?: ResponsesReasoningItem[];
  deepseekReasoning?: string;
  toolCallId?: string;
  name?: string;
}

export interface UpstreamToolCall {
  id: string;
  name: string;
  arguments: string;
}

export interface UpstreamTool {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export function upstreamEndpoint(baseUrl: string, style: ApiStyle): string {
  if (style === "responses") return `${baseUrl}/responses`;
  if (style === "messages") return `${baseUrl}/messages`;
  return `${baseUrl}/chat/completions`;
}

type AnthropicBlock =
  | AnthropicThinkingBlock
  | { type: "text"; text: string }
  | {
      type: "image";
      source: { type: "base64"; media_type: string; data: string };
    }
  | { type: "tool_use"; id: string; name: string; input: Record<string, unknown> }
  | { type: "tool_result"; tool_use_id: string; content: string };

function parseToolArguments(raw: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(raw || "{}");
    if (value && typeof value === "object" && !Array.isArray(value)) {
      return value as Record<string, unknown>;
    }
  } catch {
    /* Invalid JSON arguments are sent as an empty object. */
  }
  return {};
}

function normalizeAnthropicMessages(
  messages: UpstreamMessage[],
): Array<{ role: "user" | "assistant"; content: AnthropicBlock[] }> {
  const out: Array<{ role: "user" | "assistant"; content: AnthropicBlock[] }> = [];
  const lastUser = messages.findLastIndex((message) => message.role === "user");
  for (const [index, message] of messages.entries()) {
    const blocks: AnthropicBlock[] = [];
    if (message.role === "tool") {
      blocks.push({
        type: "tool_result",
        tool_use_id: message.toolCallId ?? "",
        content: message.content || "(无输出)",
      });
    } else {
      if (index > lastUser && message.role === "assistant" && message.anthropicThinking?.length) {
        blocks.push(...message.anthropicThinking);
      }
      if (message.content) blocks.push({ type: "text", text: message.content });
      for (const image of message.images ?? []) {
        blocks.push({
          type: "image",
          source: { type: "base64", media_type: image.mime, data: image.base64 },
        });
      }
      for (const call of message.toolCalls ?? []) {
        blocks.push({
          type: "tool_use",
          id: call.id,
          name: call.name,
          input: parseToolArguments(call.arguments),
        });
      }
    }
    if (!blocks.length) continue;
    const role: "user" | "assistant" = message.role === "assistant" ? "assistant" : "user";
    if (out.length === 0 && role !== "user") continue;
    const last = out[out.length - 1];
    if (last && last.role === role) {
      last.content.push(...blocks);
    } else {
      out.push({ role, content: blocks });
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
  const out: unknown[] = [];
  const lastUser = messages.findLastIndex((message) => message.role === "user");
  for (const [index, message] of messages.entries()) {
    if (message.role === "tool") {
      out.push({
        type: "function_call_output",
        call_id: message.toolCallId ?? "",
        output: message.content || "(无输出)",
      });
      continue;
    }
    if (index > lastUser && message.role === "assistant" && message.responsesReasoning?.length) {
      out.push(...message.responsesReasoning);
    }
    if (message.content || message.images?.length) {
      if (!message.images?.length) {
        out.push({ role: message.role, content: message.content });
      } else {
        out.push({
          role: message.role,
          content: [
            ...(message.content ? [{ type: "input_text", text: message.content }] : []),
            ...message.images.map((image) => ({
              type: "input_image",
              image_url: `data:${image.mime};base64,${image.base64}`,
            })),
          ],
        });
      }
    }
    for (const call of message.toolCalls ?? []) {
      out.push({
        type: "function_call",
        call_id: call.id,
        name: call.name,
        arguments: call.arguments,
      });
    }
  }
  return out;
}

export function buildUpstreamBody(
  style: ApiStyle,
  model: string,
  messages: UpstreamMessage[],
  systemPrompt: string,
  temperature: number,
  maxOutputTokens?: number,
  tools: UpstreamTool[] = [],
  reasoningEffort: ReasoningEffort = "auto",
  capabilities?: ModelCapabilities,
): Record<string, unknown> {
  const profile = resolveReasoningProfile(style, model, capabilities);
  const control = reasoningEffort === "auto" ? undefined : profile.controls[reasoningEffort];
  const effort = control?.type === "openai" ? control.effort : undefined;
  const deepseek = control?.type === "deepseek" ? control.effort : undefined;
  if (style === "messages") {
    const budget = control?.type === "budget" ? control.tokens : 0;
    // Anthropic Messages requires max_tokens. Leave room for thinking without
    // imposing a small fixed app-wide cap; if this still hits the provider
    // limit, the chat layer automatically continues from the partial output.
    const requiredMaxTokens =
      typeof maxOutputTokens === "number" && maxOutputTokens > 0
        ? maxOutputTokens
        : budget > 0
          ? budget + 1024
          : 8192;
    return {
      model,
      max_tokens: budget > 0 ? Math.max(requiredMaxTokens, budget + 1024) : requiredMaxTokens,
      ...(systemPrompt ? { system: systemPrompt } : {}),
      messages: normalizeAnthropicMessages(messages),
      ...(tools.length
        ? {
            tools: tools.map((tool) => ({
              name: tool.name,
              description: tool.description,
              input_schema: tool.parameters,
            })),
          }
        : {}),
      ...(deepseek === "none"
        ? { thinking: { type: "disabled" } }
        : deepseek
          ? { thinking: { type: "enabled" }, output_config: { effort: deepseek } }
          : control?.type === "adaptive"
        ? { thinking: { type: "adaptive" }, output_config: { effort: control.effort } }
        : control?.type === "budget"
          ? { thinking: { type: "enabled", budget_tokens: budget } }
          : control?.type === "disabled"
            ? { thinking: { type: "disabled" } }
            : {}),
      stream: true,
      ...(budget > 0 || control?.type === "adaptive" || (profile.deepseek && deepseek !== "none") ? {} : { temperature }),
    };
  }
  if (style === "responses") {
    return {
      model,
      instructions: systemPrompt,
      input: responsesInput(messages),
      ...(tools.length
        ? {
            tools: tools.map((tool) => ({
              type: "function",
              name: tool.name,
              description: tool.description,
              parameters: tool.parameters,
            })),
          }
        : {}),
      ...(effort ? { reasoning: { effort } } : {}),
      stream: true,
      ...(profile.omitTemperature || (profile.deepseek && effort !== "none") ? {} : { temperature }),
      ...(typeof maxOutputTokens === "number" && maxOutputTokens > 0
        ? { max_output_tokens: maxOutputTokens }
        : {}),
    };
  }
  const lastUser = profile.deepseek ? messages.findLastIndex((message) => message.role === "user") : -1;
  return {
    model,
    messages: [
      ...(systemPrompt ? [{ role: "system" as const, content: systemPrompt }] : []),
      ...messages.map((message, index) => {
        if (message.role === "tool") {
          return {
            role: "tool" as const,
            tool_call_id: message.toolCallId ?? "",
            content: message.content || "(无输出)",
          };
        }
        if (message.role === "assistant" && message.toolCalls?.length) {
          return {
            role: "assistant" as const,
            content: message.content ? openAIContent(message) : null,
            ...(profile.deepseek && index > lastUser && message.deepseekReasoning !== undefined
              ? { reasoning_content: message.deepseekReasoning }
              : {}),
            tool_calls: message.toolCalls.map((call) => ({
              id: call.id,
              type: "function" as const,
              function: { name: call.name, arguments: call.arguments },
            })),
          };
        }
        return {
          role: message.role,
          content: openAIContent(message),
        };
      }),
    ],
    ...(tools.length
      ? {
          tools: tools.map((tool) => ({
            type: "function",
            function: {
              name: tool.name,
              description: tool.description,
              parameters: tool.parameters,
            },
          })),
        }
      : {}),
    ...(effort ? { reasoning_effort: effort } : {}),
    ...(deepseek === "none"
      ? { thinking: { type: "disabled" } }
      : deepseek
        ? { thinking: { type: "enabled" }, reasoning_effort: deepseek }
        : {}),
    stream: true,
    ...(profile.omitTemperature || (profile.deepseek && deepseek !== "none") ? {} : { temperature }),
    // Let OpenAI-compatible providers use their own default/limit. The chat
    // layer continues automatically whenever finish_reason is "length".
    ...(typeof maxOutputTokens === "number" && maxOutputTokens > 0
      ? (profile.omitTemperature ? { max_completion_tokens: maxOutputTokens } : { max_tokens: maxOutputTokens })
      : {}),
  };
}

export interface UpstreamToolDelta {
  /** Accumulation key used while streaming tool arguments. */
  key: string;
  id?: string;
  name?: string;
  argumentsDelta?: string;
  /** Complete argument string (overrides accumulated deltas). */
  argumentsComplete?: string;
}

export interface UpstreamDelta {
  text: string;
  reasoning: string;
  done: boolean;
  error: string;
  finishReason?: string;
  toolCalls?: UpstreamToolDelta[];
  anthropicThinking?: {
    index: number;
    block?: AnthropicThinkingBlock;
    thinking?: string;
    signature?: string;
  };
  responsesReasoning?: ResponsesReasoningItem;
}

function responsesReasoningItem(value: unknown): ResponsesReasoningItem | undefined {
  if (!value || typeof value !== "object") return;
  const item = value as Record<string, unknown>;
  if (item.type !== "reasoning" || typeof item.id !== "string") return;
  return {
    type: "reasoning",
    id: item.id,
    summary: Array.isArray(item.summary) ? item.summary : [],
    ...(typeof item.encrypted_content === "string" ? { encrypted_content: item.encrypted_content } : {}),
  };
}

export function extractResponsesReasoning(value: unknown): ResponsesReasoningItem[] {
  if (!value || typeof value !== "object") return [];
  const { output } = value as Record<string, unknown>;
  return Array.isArray(output) ? output.flatMap(item => responsesReasoningItem(item) ?? []) : [];
}

function thinkingBlock(value: unknown): AnthropicThinkingBlock | undefined {
  if (!value || typeof value !== "object") return;
  const block = value as Record<string, unknown>;
  if (block.type === "thinking" && typeof block.thinking === "string" && typeof block.signature === "string") {
    return { type: "thinking", thinking: block.thinking, signature: block.signature };
  }
  if (block.type === "redacted_thinking" && typeof block.data === "string") {
    return { type: "redacted_thinking", data: block.data };
  }
}

export function extractAnthropicThinking(value: unknown): AnthropicThinkingBlock[] {
  if (!value || typeof value !== "object") return [];
  const { content } = value as Record<string, unknown>;
  return Array.isArray(content) ? content.flatMap(item => thinkingBlock(item) ?? []) : [];
}

function emptyDelta(): UpstreamDelta {
  return { text: "", reasoning: "", done: false, error: "", toolCalls: [] };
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
    if (obj.type === "content_block_start") {
      const block = obj.content_block as Record<string, unknown> | undefined;
      const thinking = thinkingBlock(block);
      if (thinking) {
        return {
          ...emptyDelta(),
          reasoning: thinking.type === "thinking" ? thinking.thinking : "",
          anthropicThinking: { index: Number(obj.index ?? 0), block: thinking },
        };
      }
      if (block && block.type === "tool_use") {
        const input = block.input;
        const hasInput =
          input &&
          typeof input === "object" &&
          Object.keys(input as Record<string, unknown>).length > 0;
        return {
          text: "",
          reasoning: "",
          done: false,
          error: "",
          toolCalls: [
            {
              key: String(obj.index ?? 0),
              id: typeof block.id === "string" ? block.id : undefined,
              name: typeof block.name === "string" ? block.name : undefined,
              ...(hasInput ? { argumentsComplete: JSON.stringify(input) } : {}),
            },
          ],
        };
      }
      return emptyDelta();
    }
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
        if (block.type === "input_json_delta" && typeof block.partial_json === "string") {
          return {
            text: "",
            reasoning: "",
            done: false,
            error: "",
            toolCalls: [
              {
                key: String(obj.index ?? 0),
                argumentsDelta: block.partial_json,
              },
            ],
          };
        }
        if (block.type === "thinking_delta" && typeof block.thinking === "string") {
          return {
            ...emptyDelta(), reasoning: block.thinking,
            anthropicThinking: { index: Number(obj.index ?? 0), thinking: block.thinking },
          };
        }
        if (block.type === "signature_delta" && typeof block.signature === "string") {
          return {
            ...emptyDelta(),
            anthropicThinking: { index: Number(obj.index ?? 0), signature: block.signature },
          };
        }
        if (typeof block.thinking === "string" && block.thinking) {
          return { text: "", reasoning: block.thinking, done: false, error: "" };
        }
      }
    }
    if (obj.type === "message_stop") {
      return { text: "", reasoning: "", done: true, error: "" };
    }
    if (obj.type === "message_delta") {
      const delta = obj.delta;
      if (delta && typeof delta === "object") {
        const stopReason = (delta as Record<string, unknown>).stop_reason;
        if (typeof stopReason === "string") {
          return {
            text: "",
            reasoning: "",
            done: false,
            error: "",
            finishReason: stopReason === "max_tokens" ? "length" : stopReason,
          };
        }
      }
    }
    return emptyDelta();
  }

  if (style === "responses") {
    if (
      obj.type === "response.output_item.added" ||
      obj.type === "response.output_item.done"
    ) {
      const item = obj.item as Record<string, unknown> | undefined;
      const reasoningItem = obj.type === "response.output_item.done" ? responsesReasoningItem(item) : undefined;
      if (reasoningItem) return { ...emptyDelta(), responsesReasoning: reasoningItem };
      if (item && item.type === "function_call") {
        const key = String(item.id ?? item.call_id ?? obj.output_index ?? 0);
        const args = typeof item.arguments === "string" ? item.arguments : "";
        return {
          text: "",
          reasoning: "",
          done: false,
          error: "",
          toolCalls: [
            {
              key,
              id: typeof item.call_id === "string" ? item.call_id : undefined,
              name: typeof item.name === "string" ? item.name : undefined,
              ...(obj.type === "response.output_item.done"
                ? { argumentsComplete: args }
                : args
                  ? { argumentsDelta: args }
                  : {}),
            },
          ],
        };
      }
      return emptyDelta();
    }
    if (obj.type === "response.function_call_arguments.delta") {
      if (typeof obj.delta === "string") {
        return {
          text: "",
          reasoning: "",
          done: false,
          error: "",
          toolCalls: [
            {
              key: String(obj.item_id ?? obj.output_index ?? 0),
              argumentsDelta: obj.delta,
            },
          ],
        };
      }
      return emptyDelta();
    }
    if (
      obj.type === "response.function_call_arguments.done" &&
      typeof obj.arguments === "string"
    ) {
      return {
        text: "",
        reasoning: "",
        done: false,
        error: "",
        toolCalls: [
          {
            key: String(obj.item_id ?? obj.output_index ?? 0),
            argumentsComplete: obj.arguments,
          },
        ],
      };
    }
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
    if (obj.type === "response.incomplete") {
      return {
        text: "",
        reasoning: "",
        done: true,
        error: "",
        finishReason: "length",
      };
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
  const toolCalls: UpstreamToolDelta[] = [];
  const streamedCalls = Array.isArray(delta?.tool_calls) ? delta!.tool_calls : [];
  for (let index = 0; index < streamedCalls.length; index += 1) {
    const item = streamedCalls[index];
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const fn =
      record.function && typeof record.function === "object"
        ? (record.function as Record<string, unknown>)
        : undefined;
    toolCalls.push({
      key: String(record.index ?? index),
      id: typeof record.id === "string" ? record.id : undefined,
      name: typeof fn?.name === "string" ? fn.name : undefined,
      ...(typeof fn?.arguments === "string"
        ? { argumentsDelta: fn.arguments }
        : {}),
    });
  }
  const fullCalls = Array.isArray(message?.tool_calls) ? message!.tool_calls : [];
  for (let index = 0; index < fullCalls.length; index += 1) {
    const item = fullCalls[index];
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const fn =
      record.function && typeof record.function === "object"
        ? (record.function as Record<string, unknown>)
        : undefined;
    toolCalls.push({
      key: String(record.id ?? index),
      id: typeof record.id === "string" ? record.id : undefined,
      name: typeof fn?.name === "string" ? fn.name : undefined,
      argumentsComplete: typeof fn?.arguments === "string" ? fn.arguments : "{}",
    });
  }
  if (
    toolCalls.length === 0 &&
    message?.function_call &&
    typeof message.function_call === "object"
  ) {
    const fn = message.function_call as Record<string, unknown>;
    toolCalls.push({
      key: "function_call",
      id: "call_legacy",
      name: typeof fn.name === "string" ? fn.name : undefined,
      argumentsComplete: typeof fn.arguments === "string" ? fn.arguments : "{}",
    });
  }
  return {
    text: contentToText(delta?.content ?? message?.content),
    reasoning:
      reasoningFrom(delta) || reasoningFrom(message) || reasoningFrom(obj),
    done: false,
    error: "",
    toolCalls,
    ...(typeof choice.finish_reason === "string"
      ? { finishReason: choice.finish_reason }
      : {}),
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

/** Extract tool calls from a non-streamed response body. */
export function extractFullToolCalls(
  value: unknown,
  style: ApiStyle,
): UpstreamToolCall[] {
  if (!value || typeof value !== "object") return [];
  const obj = value as Record<string, unknown>;
  const calls: UpstreamToolCall[] = [];
  const push = (id: unknown, name: unknown, args: unknown): void => {
    if (typeof name !== "string" || !name) return;
    calls.push({
      id:
        typeof id === "string" && id
          ? id
          : `call_${calls.length}_${Date.now()}`,
      name,
      arguments:
        typeof args === "string"
          ? args
          : JSON.stringify(args && typeof args === "object" ? args : {}),
    });
  };

  if (style === "messages") {
    if (!Array.isArray(obj.content)) return [];
    for (const block of obj.content) {
      if (!block || typeof block !== "object") continue;
      const record = block as Record<string, unknown>;
      if (record.type === "tool_use") {
        push(record.id, record.name, record.input);
      }
    }
    return calls;
  }

  if (style === "responses") {
    const output = obj.output;
    if (!Array.isArray(output)) return [];
    for (const item of output) {
      if (!item || typeof item !== "object") continue;
      const record = item as Record<string, unknown>;
      if (record.type === "function_call") {
        push(record.call_id ?? record.id, record.name, record.arguments);
      }
    }
    return calls;
  }

  const choices = obj.choices;
  if (!Array.isArray(choices) || !choices[0] || typeof choices[0] !== "object") {
    return [];
  }
  const message = (choices[0] as Record<string, unknown>).message;
  if (!message || typeof message !== "object") return [];
  const record = message as Record<string, unknown>;
  if (Array.isArray(record.tool_calls)) {
    for (const item of record.tool_calls) {
      if (!item || typeof item !== "object") continue;
      const call = item as Record<string, unknown>;
      const fn =
        call.function && typeof call.function === "object"
          ? (call.function as Record<string, unknown>)
          : undefined;
      push(call.id, fn?.name, fn?.arguments);
    }
  }
  if (
    calls.length === 0 &&
    record.function_call &&
    typeof record.function_call === "object"
  ) {
    const fn = record.function_call as Record<string, unknown>;
    push("call_legacy", fn.name, fn.arguments);
  }
  return calls;
}

export function publicUpstreamMessage(status: number): {
  status: number;
  message: string;
} {
  if (status === 401 || status === 403) {
    return { status: 502, message: friendlyHttpError(status, undefined, "chat") };
  }
  if (status === 429) {
    return { status: 429, message: friendlyHttpError(status, undefined, "chat") };
  }
  if (status === 400 || status === 422) {
    return { status: 400, message: friendlyHttpError(status, undefined, "chat") };
  }
  if (status === 404) {
    return { status: 404, message: friendlyHttpError(status, undefined, "chat") };
  }
  return { status: 502, message: friendlyHttpError(status >= 500 ? status : 502, undefined, "chat") };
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
