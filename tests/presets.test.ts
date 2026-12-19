import { describe, expect, it } from "vitest";

import { CLIENT_CONFIG } from "@/lib/client/config";
import { REPLY_STYLE_OPTIONS, buildSystemPrompt } from "@/lib/client/presets";
import type { Skill } from "@/lib/types";

const skill: Skill = {
  id: "s1",
  name: "翻译",
  description: "",
  prompt: "Translate everything.",
  keywords: [],
  enabled: true,
  createdAt: 1,
  updatedAt: 1,
};

describe("buildSystemPrompt", () => {
  it("orders skill, reply style and global preset", () => {
    const prompt = buildSystemPrompt({
      globalPrompt: "Global rules",
      replyStyle: "concise",
      skill,
    });
    expect(prompt.indexOf("[当前技能：翻译]")).toBeLessThan(prompt.indexOf("回复请简洁直接"));
    expect(prompt.indexOf("回复请简洁直接")).toBeLessThan(prompt.indexOf("Global rules"));
    expect(prompt).toContain("Translate everything.");
  });

  it("skips the default reply style and blank skill prompt", () => {
    const prompt = buildSystemPrompt({
      globalPrompt: "Global rules",
      replyStyle: "default",
      skill: { ...skill, prompt: "   " },
    });
    expect(prompt).toBe("Global rules");
  });

  it("falls back to the built-in default prompt and caps length", () => {
    expect(buildSystemPrompt({ globalPrompt: "   " })).toBe(CLIENT_CONFIG.defaultSystemPrompt);
    const long = buildSystemPrompt({ globalPrompt: "x".repeat(10000) });
    expect(long).toHaveLength(CLIENT_CONFIG.maxSystemPromptChars);
  });

  it("describes all reply styles and filters instructions by style", () => {
    expect(REPLY_STYLE_OPTIONS.map((item) => item.value)).toEqual([
      "default",
      "concise",
      "detailed",
      "friendly",
    ]);
    expect(buildSystemPrompt({ globalPrompt: "g", replyStyle: "detailed" })).toContain(
      "回复请尽量详细完整",
    );
    expect(buildSystemPrompt({ globalPrompt: "g", replyStyle: "friendly" })).toContain(
      "温和友善",
    );
  });

  it("stacks multiple skills in order without duplicates", () => {
    const polish: Skill = {
      ...skill,
      id: "s2",
      name: "润色",
      prompt: "Polish the answer.",
    };
    const prompt = buildSystemPrompt({
      globalPrompt: "Global rules",
      skills: [skill, polish, skill],
    });
    expect(prompt.indexOf("[当前技能：翻译]")).toBeLessThan(
      prompt.indexOf("[当前技能：润色]"),
    );
    expect(prompt.split("[当前技能：翻译]")).toHaveLength(2);
    expect(prompt).toContain("Translate everything.");
    expect(prompt).toContain("Polish the answer.");
  });
});
