import { describe, expect, it } from "vitest";

import { normalizeMathDelimiters } from "@/lib/markdown-math";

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

  it("turns unmatched left/right bars into empty delimiters", () => {
    expect(normalizeMathDelimiters("$\\left| x$")).toBe("$\\left. x$");
    expect(normalizeMathDelimiters("$x \\right|$")).toBe("$x \\right.$");
  });

  it("does not rewrite formulas inside protected code", () => {
    const source = "`$| x$` and $| x$";
    const result = normalizeMathDelimiters(source);
    expect(result).toContain("`$| x$`");
    expect(result).not.toBe(source);
  });
});
