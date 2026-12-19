import { describe, expect, it } from "vitest";

import {
  computeVirtualRange,
  estimateMessageHeight,
  VIRTUAL_OVERSCAN,
} from "@/lib/client/virtual-list";
import type { ChatMessage } from "@/lib/types";

function message(index: number, patch: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: `m${index}`,
    role: index % 2 === 0 ? "user" : "assistant",
    content: `message ${index}`,
    createdAt: index,
    ...patch,
  };
}

function messages(count: number): ChatMessage[] {
  return Array.from({ length: count }, (_, index) => message(index));
}

describe("computeVirtualRange", () => {
  it("handles an empty conversation", () => {
    expect(computeVirtualRange([], new Map(), 0, 800)).toEqual({
      start: 0,
      end: 0,
      topHeight: 0,
      bottomHeight: 0,
      totalHeight: 0,
    });
  });

  it("renders a short conversation in full", () => {
    const list = messages(3);
    const heights = new Map(list.map((item) => [item.id, 100]));
    const range = computeVirtualRange(list, heights, 0, 800);
    expect(range.start).toBe(0);
    expect(range.end).toBe(3);
    expect(range.topHeight).toBe(0);
    expect(range.bottomHeight).toBe(0);
    expect(range.totalHeight).toBe(300);
  });

  it("windows a long conversation with overscan and stable spacers", () => {
    const list = messages(200);
    const heights = new Map(list.map((item) => [item.id, 100]));
    const range = computeVirtualRange(list, heights, 5000, 800, 500);
    // windowTop = 4500 → index 45 starts the slice; windowBottom = 6300 → end 63.
    expect(range.start).toBe(45);
    expect(range.end).toBe(63);
    expect(range.topHeight).toBe(4500);
    expect(range.bottomHeight).toBe(13700);
    expect(range.totalHeight).toBe(20000);
    const rendered = (range.end - range.start) * 100;
    expect(range.topHeight + rendered + range.bottomHeight).toBe(range.totalHeight);
    expect(range.end - range.start).toBeLessThan(30);
  });

  it("prefers measured heights over estimates", () => {
    const list = messages(10);
    const heights = new Map([
      ["m0", 300],
      ["m1", 300],
      ["m2", 300],
    ]);
    const range = computeVirtualRange(list, heights, 900, 200, 0);
    // First three rows are 300px each, so the viewport at 900 starts at row 3.
    expect(range.start).toBe(3);
    expect(range.topHeight).toBe(900);
  });

  it("clamps overscrolled positions and keeps the newest row reachable", () => {
    const list = messages(50);
    const heights = new Map(list.map((item) => [item.id, 100]));
    const range = computeVirtualRange(list, heights, 999999, 600, 0);
    expect(range.start).toBe(44);
    expect(range.end).toBe(50);
    expect(range.topHeight + (range.end - range.start) * 100 + range.bottomHeight).toBe(
      range.totalHeight,
    );
    expect(range.bottomHeight).toBe(0);
  });

  it("never leaves gaps or overlaps across many scroll positions", () => {
    const list = messages(120).map((item, index) =>
      index % 5 === 0 ? { ...item, content: "长文本内容 ".repeat(40) } : item,
    );
    const heights = new Map<string, number>();
    for (let i = 0; i < 30; i += 1) heights.set(`m${i}`, 80 + (i % 7) * 40);
    const viewport = 700;
    for (let scrollTop = 0; scrollTop <= 12000; scrollTop += 317) {
      const range = computeVirtualRange(list, heights, scrollTop, viewport);
      expect(range.start).toBeGreaterThanOrEqual(0);
      expect(range.end).toBeGreaterThan(range.start);
      expect(range.end).toBeLessThanOrEqual(list.length);
      let renderedHeight = 0;
      for (let i = range.start; i < range.end; i += 1) {
        renderedHeight +=
          heights.get(list[i].id) ?? estimateMessageHeight(list[i]);
      }
      expect(
        Math.abs(
          range.topHeight + renderedHeight + range.bottomHeight - range.totalHeight,
        ),
      ).toBeLessThan(1e-6);
    }
  });

  it("uses the default overscan when none is supplied", () => {
    const list = messages(100);
    const heights = new Map(list.map((item) => [item.id, 100]));
    const range = computeVirtualRange(list, heights, 5000, 800);
    const expectedStart = Math.floor((5000 - VIRTUAL_OVERSCAN) / 100);
    expect(range.start).toBe(expectedStart);
  });
});

describe("estimateMessageHeight", () => {
  it("grows with content, reasoning, tool calls and files", () => {
    const base = estimateMessageHeight(message(0, { role: "assistant", content: "你好" }));
    const long = estimateMessageHeight(
      message(1, { role: "assistant", content: "长文本内容".repeat(200) }),
    );
    expect(long).toBeGreaterThan(base);
    const withExtras = estimateMessageHeight(
      message(2, {
        role: "assistant",
        content: "你好",
        reasoning: "思考过程",
        toolCalls: [
          {
            id: "t1",
            name: "read_file",
            arguments: "{}",
            status: "done",
            createdAt: 1,
          },
        ],
        files: [
          {
            id: "f1",
            url: "blob:x",
            name: "a.png",
            mime: "image/png",
            bytes: 10,
          },
        ],
      }),
    );
    expect(withExtras).toBeGreaterThan(base);
  });

  it("stays within sane bounds", () => {
    const tiny = estimateMessageHeight(message(0, { content: "", role: "user" }));
    const huge = estimateMessageHeight(
      message(1, { role: "assistant", content: "字".repeat(100000) }),
    );
    expect(tiny).toBeGreaterThanOrEqual(64);
    expect(huge).toBeLessThanOrEqual(12000);
  });
});
