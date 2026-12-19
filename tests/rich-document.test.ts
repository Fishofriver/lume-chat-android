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
});
