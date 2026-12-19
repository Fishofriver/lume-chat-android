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

export function normalizeSkillIds(value: unknown): string[] {
  const raw = Array.isArray(value)
    ? value
    : typeof value === "string"
      ? [value]
      : [];
  const result: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const id = item.trim();
    if (id && !result.includes(id)) result.push(id);
    if (result.length >= 12) break;
  }
  return result;
}

export interface ResolvedSkills {
  skills: Skill[];
  /** Message text with an explicit leading `/技能名` command stripped. */
  content: string;
  primaryId?: string;
}

/**
 * Resolve all skills for one message: explicit `/技能名` command first, then
 * conversation-selected skills, then automatic keyword matches (unless a slash
 * command was given). The result is ordered with the primary skill first.
 */
export function resolveSkillsForMessage(
  text: string,
  skills: Skill[],
  selectedIds?: unknown,
): ResolvedSkills {
  const enabled = skills.filter((skill) => skill.enabled);
  const byId = new Map(enabled.map((skill) => [skill.id, skill]));
  const selected = normalizeSkillIds(selectedIds)
    .map((id) => byId.get(id))
    .filter((skill): skill is Skill => Boolean(skill));
  let primary: Skill | undefined;
  let content = text;
  const trimmed = text.trimStart();
  const byCommand = [...enabled].sort((a, b) => b.name.length - a.name.length);
  for (const skill of byCommand) {
    const command = `/${skill.name}`;
    if (
      trimmed.length >= command.length &&
      trimmed.slice(0, command.length).toLowerCase() === command.toLowerCase() &&
      (trimmed.length === command.length || /\s/.test(trimmed[command.length]))
    ) {
      primary = skill;
      content = trimmed.slice(command.length).trimStart() || text;
      break;
    }
  }
  const resolved: Skill[] = [];
  const add = (skill: Skill) => {
    if (!resolved.some((item) => item.id === skill.id)) resolved.push(skill);
  };
  if (primary) add(primary);
  for (const skill of selected) add(skill);
  if (!primary) {
    const lower = text.toLowerCase();
    const matches: { skill: Skill; length: number; index: number }[] = [];
    for (const skill of enabled) {
      if (resolved.some((item) => item.id === skill.id)) continue;
      let bestLength = 0;
      let bestIndex = Number.POSITIVE_INFINITY;
      for (const keyword of skill.keywords) {
        const normalized = keyword.trim().toLowerCase();
        if (!normalized) continue;
        const index = lower.indexOf(normalized);
        if (index < 0) continue;
        if (
          normalized.length > bestLength ||
          (normalized.length === bestLength && index < bestIndex)
        ) {
          bestLength = normalized.length;
          bestIndex = index;
        }
      }
      if (bestLength > 0) {
        matches.push({ skill, length: bestLength, index: bestIndex });
      }
    }
    matches.sort((a, b) => b.length - a.length || a.index - b.index);
    for (const match of matches) add(match.skill);
  }
  return {
    skills: resolved,
    content,
    primaryId: primary?.id ?? resolved[0]?.id,
  };
}

/**
 * Find a skill triggered by a leading `/name` command or a keyword in the
 * message. Returns the stripped message for command triggers.
 */
export function matchSkillTrigger(
  text: string,
  skills: Skill[],
): { skill: Skill; content: string } | null {
  const resolved = resolveSkillsForMessage(text, skills);
  if (resolved.skills.length === 0) return null;
  return { skill: resolved.skills[0], content: resolved.content };
}

export interface SkillDraft {
  name: string;
  description: string;
  prompt: string;
  keywords: string[];
}

export function normalizeSkillKeywords(value: unknown): string[] {
  const raw = Array.isArray(value)
    ? value
    : typeof value === "string"
      ? value.split(/[,，、\n]/)
      : [];
  const keywords: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const keyword = item.trim();
    if (keyword && !keywords.includes(keyword)) keywords.push(keyword);
    if (keywords.length >= 20) break;
  }
  return keywords;
}

/**
 * Parse the JSON produced by a summarization model (tolerating code fences and
 * stray prose around the object). Returns null when no usable draft is found.
 */
export function parseSkillDraft(raw: string): SkillDraft | null {
  let text = raw.trim();
  text = text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  let data: unknown;
  try {
    data = JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
  if (!isRecord(data)) return null;
  const name = typeof data.name === "string" ? data.name.trim().slice(0, 40) : "";
  const prompt = typeof data.prompt === "string" ? data.prompt.trim().slice(0, 8000) : "";
  if (!name || !prompt) return null;
  return {
    name,
    description:
      typeof data.description === "string" ? data.description.trim().slice(0, 200) : "",
    prompt,
    keywords: normalizeSkillKeywords(data.keywords),
  };
}

export function validateSkillDraft(
  draft: SkillDraft,
  existing: Skill[],
  ignoreId?: string,
): { ok: true; draft: SkillDraft } | { ok: false; error: string } {
  const name = draft.name.trim().slice(0, 40);
  const prompt = draft.prompt.trim().slice(0, 8000);
  if (!name) return { ok: false, error: "请填写技能名称。" };
  if (name.includes("/") || /\s/.test(name)) {
    return { ok: false, error: "技能名称不能包含斜杠或空格。" };
  }
  if (!prompt) return { ok: false, error: "请填写技能提示词。" };
  const duplicate = existing.some(
    (skill) =>
      skill.id !== ignoreId && skill.name.trim().toLowerCase() === name.toLowerCase(),
  );
  if (duplicate) return { ok: false, error: "已有同名技能，请换一个名称。" };
  return {
    ok: true,
    draft: {
      name,
      description: draft.description.trim().slice(0, 200),
      prompt,
      keywords: normalizeSkillKeywords(draft.keywords),
    },
  };
}
