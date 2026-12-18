import { describe, expect, it } from "vitest";

import {
  SKILLS_STORAGE_KEY,
  SKILL_PLUGIN_OPTIONS,
  loadSkills,
  matchSkillTrigger,
  sanitizeSkill,
  saveSkills,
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
