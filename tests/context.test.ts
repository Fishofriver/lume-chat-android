import { describe, expect, it } from "vitest";

import {
  DEFAULT_CONTEXT_WINDOW_TOKENS,
  MAX_CONTEXT_WINDOW_TOKENS,
  MIN_CONTEXT_WINDOW_TOKENS,
  buildCompactionTranscript,
  computeContextUsage,
  estimateTextTokens,
  formatTokenCount,
  normalizeContextWindow,
  trimHistoryForWindow,
} from "@/lib/client/context";
import type { ApiChatMessage, ChatMessage } from "@/lib/types";

describe("context window helpers", () => {
  it("normalizes window bounds", () => {
    expect(normalizeContextWindow(undefined)).toBe(DEFAULT_CONTEXT_WINDOW_TOKENS);
    expect(normalizeContextWindow(100)).toBe(MIN_CONTEXT_WINDOW_TOKENS);
    expect(normalizeContextWindow(99_000_000)).toBe(MAX_CONTEXT_WINDOW_TOKENS);
    expect(normalizeContextWindow(65536)).toBe(65536);
  });

  it("estimates Chinese text denser than ASCII", () => {
    expect(estimateTextTokens("你好世界")).toBeGreaterThan(estimateTextTokens("abcdefgh"));
    expect(estimateTextTokens("")).toBe(0);
  });

  it("computes bounded usage percentages and formats counts", () => {
    expect(computeContextUsage(64000, 128000).percent).toBe(50);
    expect(computeContextUsage(999999, 128000).percent).toBe(100);
    expect(formatTokenCount(999)).toBe("999");
    expect(formatTokenCount(1500)).toBe("1.5k");
    expect(formatTokenCount(128000)).toBe("128k");
    expect(formatTokenCount(1500000)).toBe("1.5M");
  });

  it("trims history to newest messages while aligning to a user turn", () => {
    const messages: ApiChatMessage[] = [
      { role: "user", content: "old user" },
      { role: "assistant", content: "old assistant" },
      { role: "user", content: "new user" },
      { role: "assistant", content: "new assistant" },
    ];
    const result = trimHistoryForWindow(messages, 8192, {
      maxCount: 2,
      reserveTokens: 0,
    });
    expect(result.truncated).toBe(true);
    expect(result.messages[0].role).toBe("user");
    expect(result.messages.length).toBeLessThan(messages.length);
    expect(result.messages[result.messages.length - 1].content).toBe("new assistant");
  });

  it("keeps everything when history fits", () => {
    const messages: ApiChatMessage[] = [
      { role: "user", content: "hello" },
      { role: "assistant", content: "hi" },
    ];
    const result = trimHistoryForWindow(messages, 128000);
    expect(result.truncated).toBe(false);
    expect(result.messages).toHaveLength(2);
  });

  it("builds a bounded compaction transcript", () => {
    const messages: ChatMessage[] = Array.from({ length: 5 }, (_, index) => ({
      id: `m-${index}`,
      role: index % 2 === 0 ? "user" : "assistant",
      content: `内容 ${index} ${"x".repeat(50)}`,
      createdAt: index,
      status: "done",
    }));
    const text = buildCompactionTranscript(messages, 500);
    expect(text).toContain("用户：");
    expect(text).toContain("助手：");
    expect(text.length).toBeLessThanOrEqual(500);
  });
});
