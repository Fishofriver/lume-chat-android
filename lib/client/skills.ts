import { newId } from "@/lib/client/storage";
import type { Skill } from "@/lib/types";

export const SKILLS_STORAGE_KEY = "lume.skills.v1";

export const SKILL_PLUGIN_OPTIONS: { id: string; label: string }[] = [
  { id: "lume.runtime.linux", label: "虚拟运行环境（PRoot + Ubuntu）" },
  { id: "lume.office.libreoffice", label: "办公文件（LibreOffice）" },
];

const LEGACY_PLUGIN_IDS: Record<string, string> = {
  "virtual-runtime": "lume.runtime.linux",
  office: "lume.office.libreoffice",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function defaultSkills(): Skill[] {
  const now = Date.now();
  return [
    {
      id: "builtin-translate",
      name: "翻译",
      description: "把内容翻译成目标语言，保留原文格式。",
      prompt:
        "你是一名专业翻译。请把用户提供的内容准确、自然地翻译成用户指定的语言；未指定时译为简体中文。保留原有段落、列表与代码格式，只输出译文，必要时在末尾补充简短的术语说明。",
      keywords: ["翻译", "译成"],
      builtin: true,
      enabled: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "builtin-polish",
      name: "润色",
      description: "优化表达的清晰度、语气与逻辑。",
      prompt:
        "你是一名中文写作编辑。请在不改变原意的前提下润色用户的内容，让表达更清晰、连贯、自然，减少冗余和套话。保留事实、数字与专有名词，直接输出润色后的文本，不要解释修改理由。",
      keywords: ["润色", "改写"],
      builtin: true,
      enabled: true,
      createdAt: now,
      updatedAt: now,
    },
  ];
}

export function sanitizeSkill(value: unknown): Skill | null {
  if (!isRecord(value)) return null;
  if (typeof value.name !== "string" || !value.name.trim()) return null;
  if (typeof value.prompt !== "string" || !value.prompt.trim()) return null;
  const now = Date.now();
  const keywords = Array.isArray(value.keywords)
    ? value.keywords
        .filter((item): item is string => typeof item === "string")
        .map((item) => {
          const trimmed = item.trim();
          return LEGACY_PLUGIN_IDS[trimmed] ?? trimmed;
        })
        .filter(Boolean)
        .slice(0, 20)
    : [];
  const requiredPlugins = Array.isArray(value.requiredPlugins)
    ? Array.from(
        new Set(
          value.requiredPlugins.filter(
            (item): item is string => typeof item === "string" && item.trim().length > 0,
          ),
        ),
      )
        .slice(0, 8)
        .map((item) => item.trim())
    : [];
  return {
    id: typeof value.id === "string" && value.id ? value.id : newId(),
    name: value.name.trim().slice(0, 40),
    description: typeof value.description === "string" ? value.description.trim().slice(0, 200) : "",
    prompt: value.prompt.trim().slice(0, 8000),
    keywords,
    ...(typeof value.defaultProviderId === "string" && value.defaultProviderId
      ? { defaultProviderId: value.defaultProviderId }
      : {}),
    ...(typeof value.defaultModel === "string" && value.defaultModel
      ? { defaultModel: value.defaultModel }
      : {}),
    ...(requiredPlugins.length > 0 ? { requiredPlugins } : {}),
    ...(value.builtin === true ? { builtin: true } : {}),
    enabled: value.enabled !== false,
    createdAt: typeof value.createdAt === "number" && Number.isFinite(value.createdAt) ? value.createdAt : now,
    updatedAt: typeof value.updatedAt === "number" && Number.isFinite(value.updatedAt) ? value.updatedAt : now,
  };
}

export function loadSkills(): Skill[] {
  try {
    const raw = window.localStorage.getItem(SKILLS_STORAGE_KEY);
    if (!raw) return defaultSkills();
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || !Array.isArray(parsed.skills)) return [];
    return parsed.skills
      .map(sanitizeSkill)
      .filter((skill): skill is Skill => Boolean(skill));
  } catch {
    return [];
  }
}

export function saveSkills(skills: Skill[]): void {
  try {
    window.localStorage.setItem(SKILLS_STORAGE_KEY, JSON.stringify({ version: 1, skills }));
  } catch {
    /* Quota errors should not break the UI. */
  }
}

/**
 * Find a skill triggered by a leading `/name` command or a keyword in the
 * message. Returns the stripped message for command triggers.
 */
export function matchSkillTrigger(
  text: string,
  skills: Skill[],
): { skill: Skill; content: string } | null {
  const enabled = skills.filter((skill) => skill.enabled);
  if (enabled.length === 0) return null;
  const trimmed = text.trimStart();
  const byCommand = [...enabled].sort((a, b) => b.name.length - a.name.length);
  for (const skill of byCommand) {
    const command = `/${skill.name}`;
    if (
      trimmed.length >= command.length &&
      trimmed.slice(0, command.length).toLowerCase() === command.toLowerCase() &&
      (trimmed.length === command.length || /\s/.test(trimmed[command.length]))
    ) {
      const rest = trimmed.slice(command.length).trimStart();
      return { skill, content: rest || text };
    }
  }
  let best: { skill: Skill; keywordLength: number } | null = null;
  const lower = text.toLowerCase();
  for (const skill of enabled) {
    for (const keyword of skill.keywords) {
      const normalized = keyword.trim().toLowerCase();
      if (!normalized || !lower.includes(normalized)) continue;
      if (!best || normalized.length > best.keywordLength) {
        best = { skill, keywordLength: normalized.length };
      }
    }
  }
  return best ? { skill: best.skill, content: text } : null;
}
