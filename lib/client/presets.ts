import { CLIENT_CONFIG } from "@/lib/client/config";
import type { ReplyStyle, Skill } from "@/lib/types";

export const REPLY_STYLE_OPTIONS: Array<{
  value: ReplyStyle;
  label: string;
  description: string;
}> = [
  { value: "default", label: "默认", description: "不追加额外的风格指令。" },
  { value: "concise", label: "简洁", description: "先给结论，少铺垫，控制在必要篇幅内。" },
  { value: "detailed", label: "详细", description: "给出清晰的步骤、依据和边界情况。" },
  { value: "friendly", label: "温和", description: "语气自然友善，鼓励但不啰嗦。" },
];

const STYLE_INSTRUCTIONS: Record<Exclude<ReplyStyle, "default">, string> = {
  concise: "回复请简洁直接：先给结论或可执行步骤，省略不必要的铺垫与重复。",
  detailed: "回复请尽量详细完整：说明思路与依据，列出关键步骤和注意事项。",
  friendly: "回复请保持温和友善、自然鼓励的语气，同时保持内容准确简洁。",
};

export interface SystemPromptLayers {
  globalPrompt: string;
  replyStyle?: ReplyStyle;
  skill?: Skill | null;
  /** Additional ordered skills (multi-skill conversations). */
  skills?: Skill[];
}

/**
 * Compose the system prompt from layered sources: the selected skill, the reply
 * style and the global preset (or built-in default). The built-in safety and
 * format instructions always remain the base; all layers are length-capped by
 * CLIENT_CONFIG.maxSystemPromptChars, matching what the native bridge receives.
 */
export function buildSystemPrompt(layers: SystemPromptLayers): string {
  const base = layers.globalPrompt.trim() || CLIENT_CONFIG.defaultSystemPrompt;
  const parts: string[] = [];
  const skills: Skill[] = [];
  for (const skill of [layers.skill ?? null, ...(layers.skills ?? [])]) {
    if (!skill || !skill.prompt.trim()) continue;
    if (skills.some((item) => item.id === skill.id)) continue;
    skills.push(skill);
  }
  for (const skill of skills) {
    parts.push(`[当前技能：${skill.name}]\n${skill.prompt.trim()}`);
  }
  if (layers.replyStyle && layers.replyStyle !== "default") {
    parts.push(STYLE_INSTRUCTIONS[layers.replyStyle]);
  }
  parts.push(base);
  return parts.join("\n\n").slice(0, CLIENT_CONFIG.maxSystemPromptChars);
}
