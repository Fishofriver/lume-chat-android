import { describe, expect, it } from "vitest";

import {
  isReasoningEffort,
  modelSupportsReasoningEffort,
  reasoningBudgetTokens,
  reasoningEffortLabel,
} from "@/lib/reasoning";

describe("reasoning helpers", () => {
  it("validates and labels effort levels", () => {
    expect(isReasoningEffort("auto")).toBe(true);
    expect(isReasoningEffort("high")).toBe(true);
    expect(isReasoningEffort("ultra")).toBe(false);
    expect(reasoningEffortLabel(undefined)).toBe("自动");
    expect(reasoningEffortLabel("medium")).toBe("中");
    expect(reasoningBudgetTokens("low")).toBe(1024);
    expect(reasoningBudgetTokens("medium")).toBe(4096);
    expect(reasoningBudgetTokens("high")).toBe(8192);
  });

  it("detects known reasoning and non-reasoning models", () => {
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
