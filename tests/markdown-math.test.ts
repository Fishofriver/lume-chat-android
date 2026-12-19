import { describe, expect, it } from "vitest";

import { normalizeMarkdownContent, normalizeMathDelimiters } from "@/lib/markdown-math";

describe("normalizeMathDelimiters", () => {
  it("leaves plain text alone", () => {
    expect(normalizeMathDelimiters("hello world")).toBe("hello world");
  });

  it("converts inline and display LaTeX delimiters", () => {
    expect(normalizeMathDelimiters("value \\(x+1\\) ok")).toBe("value $x+1$ ok");
    expect(normalizeMathDelimiters("before\n\\[\na^2+b^2=c^2\n\\]\nafter")).toBe(
      "before\n$$\na^2+b^2=c^2\n$$\nafter",
    );
    expect(normalizeMathDelimiters("inline \\[ a+b \\] here")).toBe(
      "inline $$a+b$$ here",
    );
  });

  it("protects code fences, inline code and existing dollar math", () => {
    const source = "```\n\\(x\\)\n```\n`\\(y\\)` and $z$ and \\(w\\)";
    expect(normalizeMathDelimiters(source)).toBe(
      "```\n\\(x\\)\n```\n`\\(y\\)` and $z$ and $w$",
    );
  });

  it("fixes an odd stray bar in a formula", () => {
    const result = normalizeMathDelimiters("$e^{i\\pi} + | 1 = 0$");
    expect(result).not.toContain("|");
    expect(result).toContain("e^{i\\pi}");
    expect(result).toContain("1 = 0");
  });

  it("keeps paired bars and absolute values", () => {
    expect(normalizeMathDelimiters("$|x|$")).toBe("$|x|$");
    expect(normalizeMathDelimiters("$\\left|x\\right|$")).toBe(
      "$\\left|x\\right|$",
    );
    expect(normalizeMathDelimiters("$$\\lvert a \\rvert$$")).toBe(
      "$$\\lvert a \\rvert$$",
    );
  });

  it("removes unmatched left/right bar delimiters completely", () => {
    expect(normalizeMathDelimiters("$\\left| x$")).toBe("$ x$");
    expect(normalizeMathDelimiters("$x \\right|$")).toBe("$x $");
    expect(
      normalizeMathDelimiters(
        "$\\left| x + | y \\right|$",
      ),
    ).toBe("$\\left| x +  y \\right|$");
  });

  it("does not rewrite formulas inside protected code", () => {
    const source = "`$| x$` and $| x$";
    const result = normalizeMathDelimiters(source);
    expect(result).toContain("`$| x$`");
    expect(result).not.toBe(source);
  });

  it("handles LaTeX norm bars with prefix macros", () => {
    expect(normalizeMathDelimiters("$|x| + |$")).toBe("$|x| + $");
    expect(normalizeMathDelimiters("$\\left\\lvert x \\right\\rvert$")).toBe(
      "$\\left\\lvert x \\right\\rvert$",
    );
    expect(normalizeMathDelimiters("$\\lVert x \\rVert$")).toBe(
      "$\\lVert x \\rVert$",
    );
    expect(normalizeMathDelimiters("$\\bigl| x \\bigr|$")).toBe(
      "$\\bigl| x \\bigr|$",
    );
    expect(normalizeMathDelimiters("$\\varepsilon = \\frac{\\mu_0 I v}{2\\pi} | \\ln \\frac{a+b}{a}$")).toBe(
      "$\\varepsilon = \\frac{\\mu_0 I v}{2\\pi}  \\ln \\frac{a+b}{a}$",
    );
  });
});

describe("normalizeMarkdownContent", () => {
  it("separates a closing bold marker from following CJK text after punctuation", () => {
    expect(normalizeMarkdownContent("**答案：**金属杆 CD 的感应电动势大小")).toBe(
      "**答案：** 金属杆 CD 的感应电动势大小",
    );
    expect(normalizeMarkdownContent("这是**重点：**内容")).toBe(
      "这是**重点：** 内容",
    );
  });

  it("does not change bold markers inside protected code or math", () => {
    expect(normalizeMarkdownContent("`**答案：**金属`")).toBe("`**答案：**金属`");
    expect(normalizeMarkdownContent("$**答案：**金属$")).toBe("$**答案：**金属$");
  });

  it("trims spaces inside paired bold markers produced by models", () => {
    expect(
      normalizeMarkdownContent(
        "Word 文档已生成：** 晚归.docx**（对话中有文件卡片，可预览、下载）。",
      ),
    ).toBe("Word 文档已生成：**晚归.docx**（对话中有文件卡片，可预览、下载）。");
    expect(normalizeMarkdownContent("** 重点 **内容")).toBe("**重点**内容");
    expect(normalizeMarkdownContent("**重点 **内容")).toBe("**重点**内容");
    expect(normalizeMarkdownContent("__ 重点 __")).toBe("__重点__");
  });

  it("keeps identifier underscores and unmatched markers untouched", () => {
    expect(normalizeMarkdownContent("foo__ bar__baz")).toBe("foo__ bar__baz");
    expect(normalizeMarkdownContent("金额 ** 100 元")).toBe("金额 ** 100 元");
  });
});
