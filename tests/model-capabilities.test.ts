import { describe, expect, it } from "vitest";

import {
  modelSupportsReasoning,
  modelSupportsTools,
  modelSupportsVision,
  resolveModelCapabilities,
  sanitizeModelCapabilities,
} from "@/lib/client/model-capabilities";
import { adaptChatHistory } from "@/lib/client/history-adapt";
import type { ApiChatMessage } from "@/lib/types";

describe("model capabilities", () => {
  it("detects DeepSeek V4 / V4.1 Flash, MiniMax M4 and other vision models", () => {
    expect(modelSupportsVision("deepseek-v4.1-flash")).toBe(true);
    expect(modelSupportsVision("deepseek-v4-flash")).toBe(true);
    expect(modelSupportsVision("deepseek-flash")).toBe(true);
    expect(modelSupportsVision("deepseek-chat")).toBe(false);
    expect(modelSupportsVision("deepseek-reasoner")).toBe(false);
    expect(modelSupportsVision("gpt-4o-mini")).toBe(true);
    expect(modelSupportsVision("MiniMax-M4")).toBe(true);
    expect(modelSupportsVision("MiniMax-M4-Highspeed")).toBe(true);
    expect(modelSupportsVision("minimax-m4")).toBe(true);
    expect(modelSupportsVision("MiniMax-Text-01")).toBe(false);
  });

  it("lets an explicit override win over auto detection", () => {
    const on = resolveModelCapabilities("my-text-model", "My Text Model", {
      vision: "on",
      tools: "off",
      reasoning: "on",
    });
    expect(on.vision).toBe(true);
    expect(on.tools).toBe(false);
    expect(on.reasoning).toBe(true);
    expect(on.overrides).toEqual({ vision: true, tools: true, reasoning: true });

    expect(modelSupportsVision("deepseek-v4.1-flash", undefined, { vision: "off" })).toBe(
      false,
    );
    expect(modelSupportsTools("gpt-4o", undefined, { tools: "off" })).toBe(false);
    expect(modelSupportsReasoning("deepseek-v4.1-flash", undefined, { reasoning: "off" })).toBe(
      false,
    );
  });

  it("sanitizes stored overrides and ignores auto values", () => {
    expect(sanitizeModelCapabilities({ vision: "on", tools: "auto", reasoning: "off" })).toEqual({
      vision: "on",
      reasoning: "off",
    });
    expect(sanitizeModelCapabilities({ vision: "auto", tools: "auto" })).toBeUndefined();
    expect(sanitizeModelCapabilities(null)).toBeUndefined();
  });
});

describe("adaptChatHistory", () => {
  const history: ApiChatMessage[] = [
    { role: "user", content: "帮我查目录" },
    {
      role: "assistant",
      content: "我来看看。",
      toolCalls: [{ id: "call-1", name: "list_directory", arguments: "{\"directory\":\"Lume\"}" }],
    },
    {
      role: "tool",
      toolCallId: "call-1",
      name: "list_directory",
      content: "file-a.txt\nfile-b.txt",
    },
    { role: "assistant", content: "已找到两个文件。" },
  ];

  it("leaves history intact when the target model supports tools", () => {
    expect(adaptChatHistory(history, { tools: true })).toBe(history);
  });

  it("flattens tool calls and results for models without tool support", () => {
    const adapted = adaptChatHistory(history, { tools: false });
    expect(adapted.some((message) => message.role === "tool")).toBe(false);
    expect(adapted.flatMap((message) => message.toolCalls ?? [])).toHaveLength(0);
    const assistant = adapted.find((message) => message.role === "assistant");
    expect(assistant?.content).toContain("此前调用过工具：list_directory");
    expect(assistant?.content).toContain("file-a.txt");
    expect(
      adapted.some(
        (message) => message.role === "assistant" && message.content.includes("已找到两个文件。"),
      ),
    ).toBe(true);
  });
});
