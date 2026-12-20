import { describe, expect, it } from "vitest";

import {
  isRichComposeFormat,
  normalizeRichDocumentSpec,
} from "@/lib/client/rich-document";

describe("rich document schema", () => {
  it("recognises rich compose formats", () => {
    expect(isRichComposeFormat("docx")).toBe(true);
    expect(isRichComposeFormat("xlsx")).toBe(true);
    expect(isRichComposeFormat("pptx")).toBe(false);
  });

  it("accepts calc cells with formulas, styles and text objects", () => {
    const spec = normalizeRichDocumentSpec({
      kind: "calc",
      sheets: [
        {
          name: "销售数据",
          rows: [
            [
              { text: "产品", bold: true, background: "#DCE6F1", align: "center" },
              "数量",
            ],
            ["苹果", 3, { formula: "=B2*2", color: "#C0392B" }],
          ],
        },
      ],
    });
    expect(spec.kind).toBe("calc");
    expect(spec.sheets).toHaveLength(1);
  });

  it("infers calc for sheets and writer for blocks", () => {
    const calc = normalizeRichDocumentSpec({
      sheets: [{ rows: [["a", 1]] }],
    });
    expect(calc.kind).toBe("calc");
    const writer = normalizeRichDocumentSpec({
      blocks: [{ type: "paragraph", text: "hello" }],
    });
    expect(writer.kind).toBe("writer");
  });

  it("rejects unsupported block types and oversized tables", () => {
    expect(() =>
      normalizeRichDocumentSpec({ blocks: [{ type: "video" }] }),
    ).toThrow(/type/);
    expect(() =>
      normalizeRichDocumentSpec({
        kind: "writer",
        blocks: [{ type: "table", rows: Array.from({ length: 201 }, () => ["x"]) }],
      }),
    ).toThrow(/表格行数/);
  });

  it("rejects unsupported cell objects and missing formula content", () => {
    expect(() =>
      normalizeRichDocumentSpec({
        sheets: [{ rows: [[{ foo: "bar" }]] }],
      }),
    ).toThrow(/单元格值不支持/);
    expect(() =>
      normalizeRichDocumentSpec({
        blocks: [{ type: "formula", align: "center" }],
      }),
    ).toThrow(/formula/);
  });

  it("accepts writer formula blocks for LibreOffice composition", () => {
    const spec = normalizeRichDocumentSpec({
      kind: "writer",
      blocks: [
        { type: "formula", formula: "\\mathcal{E}=\\frac{\\mu_0 I v}{2\\pi}\\ln\\frac{a+b}{a}" },
      ],
    });
    const blocks = spec.blocks as Record<string, unknown>[];
    expect(blocks[0]).toMatchObject({
      type: "formula",
      formula: "\\mathcal{E}=\\frac{\\mu_0 I v}{2\\pi}\\ln\\frac{a+b}{a}",
    });
  });

  it("folds paragraph/heading text styles into runs", () => {
    const spec = normalizeRichDocumentSpec({
      kind: "writer",
      blocks: [
        { type: "paragraph", text: "蓝色文字", color: "#0563C1", bold: true },
        {
          type: "heading",
          level: 2,
          runs: [{ text: "保留红色", color: "red" }, { text: "继承蓝色" }],
          color: "#0563C1",
        },
      ],
    });
    const blocks = spec.blocks as Record<string, unknown>[];
    expect(blocks[0].runs).toEqual([{ text: "蓝色文字", color: "#0563C1", bold: true }]);
    expect(blocks[1].runs).toEqual([
      { text: "保留红色", color: "red" },
      { text: "继承蓝色", color: "#0563C1" },
    ]);
  });

  it("propagates list item and table cell text styles", () => {
    const spec = normalizeRichDocumentSpec({
      kind: "writer",
      blocks: [
        {
          type: "list",
          items: ["继承块级绿色", { text: "本项紫色", color: "#7030A0" }],
          color: "green",
        },
        {
          type: "table",
          headers: ["表头"],
          rows: [
            ["普通单元格", { text: "红色单元格", color: "#C00000" }],
          ],
          color: "#0563C1",
        },
      ],
    });
    const blocks = spec.blocks as Record<string, unknown>[];
    const items = blocks[0].items as Record<string, unknown>[];
    expect(items[0].runs).toEqual([{ text: "继承块级绿色", color: "green" }]);
    expect(items[1].runs).toEqual([{ text: "本项紫色", color: "#7030A0" }]);
    const table = blocks[1] as { headers: unknown[]; rows: unknown[][] };
    expect(table.headers[0]).toMatchObject({
      text: "表头",
      runs: [{ text: "表头", color: "#0563C1" }],
    });
    expect(table.rows[0][0]).toMatchObject({
      text: "普通单元格",
      runs: [{ text: "普通单元格", color: "#0563C1" }],
    });
    expect(table.rows[0][1]).toMatchObject({
      text: "红色单元格",
      runs: [{ text: "红色单元格", color: "#C00000" }],
    });
  });

  it("propagates item and cell styles even without block-level style", () => {
    const spec = normalizeRichDocumentSpec({
      kind: "writer",
      blocks: [
        {
          type: "list",
          items: [{ text: "仅本项红色", color: "red" }],
        },
        {
          type: "table",
          headers: [{ text: "表头蓝色", color: "blue" }],
          rows: [[{ text: "单元格绿色", color: "green" }]],
        },
      ],
    });
    const blocks = spec.blocks as Record<string, unknown>[];
    const items = blocks[0].items as Record<string, unknown>[];
    expect(items[0].runs).toEqual([{ text: "仅本项红色", color: "red" }]);
    const table = blocks[1] as { headers: unknown[]; rows: unknown[][] };
    expect(table.headers[0]).toMatchObject({
      text: "表头蓝色",
      runs: [{ text: "表头蓝色", color: "blue" }],
    });
    expect(table.rows[0][0]).toMatchObject({
      text: "单元格绿色",
      runs: [{ text: "单元格绿色", color: "green" }],
    });
  });
});
