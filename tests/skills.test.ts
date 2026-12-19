import { describe, expect, it } from "vitest";

import {
  SKILLS_STORAGE_KEY,
  SKILL_PLUGIN_OPTIONS,
  loadSkills,
  matchSkillTrigger,
  normalizeSkillIds,
  normalizeSkillKeywords,
  parseSkillDraft,
  resolveSkillsForMessage,
  sanitizeSkill,
  saveSkills,
  validateSkillDraft,
} from "@/lib/client/skills";
import type { Skill } from "@/lib/types";

function skill(patch: Partial<Skill> = {}): Skill {
  return {
    id: "s1",
    name: "Custom",
    description: "",
    prompt: "Do the thing",
    keywords: [],
    enabled: true,
    createdAt: 1,
    updatedAt: 1,
    ...patch,
  };
}

describe("skills sanitization and storage", () => {
  it("exposes the two plugin capabilities with their extension ids", () => {
    expect(SKILL_PLUGIN_OPTIONS.map((item) => item.id)).toEqual([
      "lume.runtime.linux",
      "lume.office.libreoffice",
    ]);
  });

  it("returns built-in skills when nothing is stored", () => {
    const skills = loadSkills();
    expect(skills.map((item) => item.id)).toEqual(["builtin-translate", "builtin-polish"]);
    expect(skills.every((item) => item.builtin && item.enabled)).toBe(true);
  });

  it("sanitizes fields, limits arrays and defaults enabled to true", () => {
    const longName = "n".repeat(60);
    const result = sanitizeSkill({
      name: longName,
      prompt: "p".repeat(9000),
      description: "d".repeat(300),
      keywords: Array.from({ length: 30 }, (_, index) => ` k${index} `),
      requiredPlugins: [
        "office",
        "virtual-runtime",
        "virtual-runtime",
        " ",
        "lume.runtime.linux",
      ],
      enabled: undefined,
    });
    expect(result).not.toBeNull();
    expect(result!.name).toHaveLength(40);
    expect(result!.prompt).toHaveLength(8000);
    expect(result!.description).toHaveLength(200);
    expect(result!.keywords).toHaveLength(20);
    expect(result!.keywords[0]).toBe("k0");
    expect(result!.requiredPlugins).toEqual(["office", "virtual-runtime", "lume.runtime.linux"]);
    expect(result!.enabled).toBe(true);
  });

  it("rejects invalid skill values", () => {
    expect(sanitizeSkill(null)).toBeNull();
    expect(sanitizeSkill({ prompt: "x" })).toBeNull();
    expect(sanitizeSkill({ name: "x" })).toBeNull();
    expect(sanitizeSkill({ name: "   ", prompt: "x" })).toBeNull();
  });

  it("saves and loads skills", () => {
    const skills = [skill({ id: "custom-1", name: "翻译助手", keywords: ["译"] })];
    saveSkills(skills);
    const loaded = loadSkills();
    expect(loaded).toHaveLength(1);
    expect(loaded[0]).toMatchObject({ id: "custom-1", name: "翻译助手", keywords: ["译"] });

    localStorage.setItem(SKILLS_STORAGE_KEY, JSON.stringify({ skills: [{ name: "" }] }));
    expect(loadSkills()).toEqual([]);
  });
});

describe("matchSkillTrigger", () => {
  const translate = skill({
    id: "translate",
    name: "翻译",
    keywords: ["翻译", "译成"],
  });
  const polish = skill({ id: "polish", name: "润色", keywords: ["润色"] });
  const disabled = skill({ id: "disabled", name: "停用", keywords: ["停用"], enabled: false });

  it("matches a leading /name command case-insensitively and strips it", () => {
    expect(matchSkillTrigger("/翻译 Hello world", [translate])).toMatchObject({
      skill: { id: "translate" },
      content: "Hello world",
    });
    expect(matchSkillTrigger("  /翻译   Hello", [translate])?.content).toBe("Hello");
    // Without a whitespace boundary this is not a slash command; the keyword
    // trigger still matches but must not strip the text.
    expect(matchSkillTrigger("/翻译Hello", [translate])).toMatchObject({
      skill: { id: "translate" },
      content: "/翻译Hello",
    });
  });

  it("returns the original text when the command has no body", () => {
    const result = matchSkillTrigger("/翻译", [translate]);
    expect(result?.skill.id).toBe("translate");
    expect(result?.content).toBe("/翻译");
  });

  it("matches keywords anywhere in the message", () => {
    expect(matchSkillTrigger("请帮我润色这段话", [translate, polish])).toMatchObject({
      skill: { id: "polish" },
      content: "请帮我润色这段话",
    });
    expect(matchSkillTrigger("请翻译成英文", [translate, polish])?.skill.id).toBe("translate");
  });

  it("prefers the longest matching keyword and skips disabled skills", () => {
    const short = skill({ id: "short", name: "短", keywords: ["abc"] });
    const long = skill({ id: "long", name: "长", keywords: ["abcdef"] });
    expect(matchSkillTrigger("xxabcdefxx", [short, long])?.skill.id).toBe("long");
    expect(matchSkillTrigger("停用 abc", [disabled])).toBeNull();
    expect(matchSkillTrigger("anything", [])).toBeNull();
  });
});

describe("conversation skills resolution", () => {
  const translate = skill({ id: "translate", name: "翻译", keywords: ["翻译", "译成"] });
  const polish = skill({ id: "polish", name: "润色", keywords: ["润色"] });
  const code = skill({ id: "code", name: "代码", prompt: "Review code", keywords: ["代码"] });
  const disabled = skill({ id: "disabled", name: "停用", keywords: ["停用"], enabled: false });

  it("strips a /name prefix and prefers it over conversation selection", () => {
    const result = resolveSkillsForMessage("/翻译 hello", [translate, polish], ["polish"]);
    expect(result.content).toBe("hello");
    expect(result.primaryId).toBe("translate");
    expect(result.skills.map((item) => item.id)).toEqual(["translate", "polish"]);
  });

  it("adds keyword matches only when no slash command is present", () => {
    const result = resolveSkillsForMessage("请帮我润色这段代码", [translate, polish, code], []);
    expect(result.content).toBe("请帮我润色这段代码");
    expect(result.skills.map((item) => item.id)).toEqual(["polish", "code"]);
    expect(result.skills[0].id).toBe("polish");
  });

  it("skips disabled and unknown selected skills", () => {
    expect(
      resolveSkillsForMessage("hello", [translate, disabled], ["disabled", "missing", "translate"])
        .skills.map((item) => item.id),
    ).toEqual(["translate"]);
    expect(resolveSkillsForMessage("停用", [disabled], ["disabled"]).skills).toEqual([]);
  });

  it("deduplicates normalized skill ids", () => {
    expect(normalizeSkillIds(["a", "a", " b ", "", 1, null])).toEqual(["a", "b"]);
    expect(normalizeSkillIds("a")).toEqual(["a"]);
  });
});

describe("skill drafts", () => {
  it("parses a fenced JSON draft and validates it", () => {
    const draft = parseSkillDraft(
      '```json\n{"name":"周报助手","description":"整理周报","keywords":["周报","总结"],"prompt":"按模板输出周报"}\n```',
    );
    expect(draft).toMatchObject({
      name: "周报助手",
      description: "整理周报",
      keywords: ["周报", "总结"],
      prompt: "按模板输出周报",
    });
    expect(validateSkillDraft(draft!, [])).toEqual({ ok: true, draft });
  });

  it("rejects invalid drafts and duplicate or malformed names", () => {
    expect(parseSkillDraft("not json")).toBeNull();
    expect(
      parseSkillDraft('{"name":"","prompt":""}'),
    ).toBeNull();
    const draft = { name: "翻译", description: "", keywords: [], prompt: "do it" };
    expect(
      validateSkillDraft(draft, [skill({ id: "translate", name: "翻译" })]),
    ).toMatchObject({ ok: false });
    expect(
      validateSkillDraft({ ...draft, name: "a/b" }, []),
    ).toMatchObject({ ok: false });
    expect(
      validateSkillDraft({ ...draft, name: "周报" }, [], "other"),
    ).toMatchObject({ ok: true });
  });

  it("normalizes comma separated keywords", () => {
    expect(normalizeSkillKeywords(" 周报, 总结,报告 ")).toEqual(["周报", "总结", "报告"]);
    expect(normalizeSkillKeywords(",,")).toEqual([]);
  });
});
