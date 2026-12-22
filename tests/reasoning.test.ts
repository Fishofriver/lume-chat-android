import { describe, expect, it, vi } from "vitest";

import {
  effectiveReasoningEffort,
  modelSupportsReasoningEffort,
  normalizeReasoningEffort,
  REASONING_EFFORT_OPTIONS,
  resolveReasoningProfile,
} from "@/lib/reasoning";
import { loadSettings, sanitizeSettings, saveSettings, SETTINGS_STORAGE_KEY } from "@/lib/client/storage";

describe("reasoning preferences", () => {
  it("has four labeled explicit levels and a compatible provider-default preference", () => {
    expect(REASONING_EFFORT_OPTIONS.map(({ value }) => value)).toEqual(["none", "low", "high", "max"]);
    for (const effort of ["auto", "none", "low", "high", "max"]) {
      expect(normalizeReasoningEffort(effort)).toBe(effort);
    }
    expect(normalizeReasoningEffort("medium")).toBe("low");
    expect(normalizeReasoningEffort("ultra")).toBe("auto");
  });

  it("migrates legacy settings and reports the migration only while reading the old value", () => {
    const notice = vi.fn();
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({ providerId: "local", reasoningEffort: "medium" }));
    const restored = loadSettings(notice);
    expect(restored).toMatchObject({ providerId: "local", reasoningEffort: "low" });
    expect(notice).toHaveBeenCalledTimes(1);
    saveSettings(restored);
    expect(loadSettings(notice).reasoningEffort).toBe("low");
    expect(notice).toHaveBeenCalledTimes(1);
    expect(sanitizeSettings({ reasoningEffort: "max" }).reasoningEffort).toBe("max");
    localStorage.removeItem(SETTINGS_STORAGE_KEY);
  });

  it("validates the preference separately for each model, channel override, and protocol", () => {
    const standard = resolveReasoningProfile("chat", "gpt-5.2-2025-12-11");
    expect(effectiveReasoningEffort(standard, "max")).toBe("max");
    expect(effectiveReasoningEffort(resolveReasoningProfile("chat", "gpt-5"), "max")).toBe("auto");
    expect(effectiveReasoningEffort(resolveReasoningProfile("responses", "gpt-5.2", { reasoning: "off" }), "max")).toBe("auto");
    expect(effectiveReasoningEffort(resolveReasoningProfile("messages", "gpt-5.2"), "max")).toBe("auto");
    expect(effectiveReasoningEffort(resolveReasoningProfile("chat", "unknown", { reasoning: "on" }), "high")).toBe("auto");
    expect(effectiveReasoningEffort(resolveReasoningProfile("chat", "gpt-4o-mini"), "none")).toBe("auto");
  });

  it("keeps broad capability detection independent from accepted wire values", () => {
    expect(modelSupportsReasoningEffort("gpt-6.2-sol")).toBe(true);
    expect(modelSupportsReasoningEffort("o3-mini")).toBe(true);
    expect(modelSupportsReasoningEffort("claude-4-sonnet")).toBe(true);
    expect(modelSupportsReasoningEffort("deepseek-v4.1-flash")).toBe(true);
    expect(modelSupportsReasoningEffort("gpt-4o-mini")).toBe(false);
    expect(modelSupportsReasoningEffort("gpt-3.5-turbo")).toBe(false);
    expect(modelSupportsReasoningEffort("claude-3-5-sonnet")).toBe(false);
    expect(modelSupportsReasoningEffort("")).toBe(false);
  });
});
