import { z } from "zod";

import type { ServerConfig } from "@/lib/server/config";

export interface ChatRequest {
  sessionId: string;
  messages: Array<{
    role: "user" | "assistant";
    content: string;
    attachments?: Array<{ id: string; name: string }>;
  }>;
  providerId?: string;
  model: string;
  temperature: number;
  systemPrompt?: string;
  fileArtifacts?: boolean;
}

export interface ValidationFailure {
  ok: false;
  message: string;
}

export type ValidationResult =
  | { ok: true; data: ChatRequest }
  | ValidationFailure;

export function parseChatRequest(input: unknown, config: ServerConfig): ValidationResult {
  const messageSchema = z
    .object({
      role: z.enum(["user", "assistant"]),
      content: z
        .string()
        .min(1, "消息不能为空")
        .max(config.maxMessageChars, `单条消息不能超过 ${config.maxMessageChars} 个字符`)
        .refine((value) => value.trim().length > 0, "消息不能只有空白字符"),
      attachments: z
        .array(
          z.object({
            id: z
              .string()
              .regex(
                /^up-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[a-z0-9]+$/i,
                "附件标识不正确",
              ),
            name: z.string().max(200).optional().default(""),
          }),
        )
        .max(8, "每条消息最多 8 个附件")
        .optional(),
    })
    .strict();

  const schema = z
    .object({
      sessionId: z
        .string()
        .min(8, "缺少有效的匿名会话标识")
        .max(128, "匿名会话标识过长")
        .regex(/^[A-Za-z0-9._:-]+$/, "匿名会话标识格式不正确"),
      messages: z
        .array(messageSchema)
        .min(1, "至少需要一条消息")
        .max(config.maxMessages, `消息数量超过限制（最多 ${config.maxMessages} 条）`),
      providerId: z.string().min(1, "服务商标识不能为空").max(128).optional(),
      model: z.string().min(1, "请选择模型").max(128, "模型名称过长"),
      temperature: z
        .number()
        .finite("temperature 必须是有限数字")
        .min(0, "temperature 必须在 0 到 2 之间")
        .max(2, "temperature 必须在 0 到 2 之间")
        .optional(),
      systemPrompt: z
        .string()
        .max(config.maxSystemPromptChars, `系统提示词不能超过 ${config.maxSystemPromptChars} 个字符`)
        .optional(),
      fileArtifacts: z.boolean().optional(),
    })
    .strict();

  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message || "请求参数不正确",
    };
  }

  const value = parsed.data;
  const model = value.model.trim();
  if (!model) return { ok: false, message: "请选择模型" };

  const lastMessage = value.messages[value.messages.length - 1];
  if (lastMessage?.role !== "user") {
    return { ok: false, message: "最后一条消息必须来自用户" };
  }

  const totalChars = value.messages.reduce((total, item) => total + item.content.length, 0);
  if (totalChars > config.maxTotalChars) {
    return { ok: false, message: "对话内容过长，请开启新对话或缩短内容" };
  }

  return {
    ok: true,
    data: {
      sessionId: value.sessionId,
      messages: value.messages,
      providerId: value.providerId,
      model,
      temperature: value.temperature ?? config.defaultTemperature,
      systemPrompt: value.systemPrompt,
      fileArtifacts: value.fileArtifacts,
    },
  };
}
