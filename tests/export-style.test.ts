import { describe, expect, it } from "vitest";

import { normalizeExportStyle } from "@/lib/client/export";

describe("normalizeExportStyle", () => {
  it("keeps valid alignment, font and sized values", () => {
    expect(
      normalizeExportStyle({
        titleAlign: "center",
        bodyAlign: "justify",
        fontFamily: " 宋体 ",
        fontSizePt: 12,
        titleFontSizePt: 22,
      }),
    ).toEqual({
      titleAlign: "center",
      bodyAlign: "justify",
      fontFamily: "宋体",
      fontSizePt: 12,
      titleFontSizePt: 22,
    });
  });

  it("ignores unknown alignment and invalid sizes, and truncates long font names", () => {
    expect(
      normalizeExportStyle({
        titleAlign: "middle",
        bodyAlign: "weird",
        fontFamily: "x".repeat(120),
        fontSizePt: 1,
        titleFontSizePt: NaN,
      }),
    ).toEqual({ fontFamily: "x".repeat(60), fontSizePt: 8 });
  });

  it("clamps font sizes into supported ranges and rounds to 0.5pt", () => {
    expect(
      normalizeExportStyle({ fontSizePt: 99, titleFontSizePt: 0 }),
    ).toEqual({ fontSizePt: 24, titleFontSizePt: 10 });
    expect(
      normalizeExportStyle({ fontSizePt: 11.24, titleFontSizePt: 18.26 }),
    ).toEqual({ fontSizePt: 11, titleFontSizePt: 18.5 });
  });

  it("ignores snake_case keys (tool executor maps them before normalizing)", () => {
    expect(
      normalizeExportStyle({
        title_align: "right",
        body_align: "center",
      }),
    ).toEqual({});
  });
});
