import { LumeExtensions } from "@/lib/client/extensions";
import type { ExportFormat, RenderedExport } from "@/lib/client/export";

export const RICH_COMPOSE_FORMATS = ["docx", "pdf", "xlsx", "csv"] as const;
export type RichComposeFormat = (typeof RICH_COMPOSE_FORMATS)[number];

const MAX_BLOCKS = 600;
const MAX_SHEETS = 20;
const MAX_ROWS = 2000;
const MAX_COLUMNS = 200;
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const BLOCK_TYPES = new Set([
  "paragraph",
  "heading",
  "list",
  "formula",
  "table",
  "image",
  "toc",
  "page_break",
]);

export type RichDocumentSpec = Record<string, unknown>;

export function isRichComposeFormat(format: string): format is RichComposeFormat {
  return (RICH_COMPOSE_FORMATS as readonly string[]).includes(format);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function fail(message: string): never {
  throw new Error(message);
}

function normalizeImageBlock(block: Record<string, unknown>, index: number): Record<string, unknown> {
  const raw = block.data;
  if (typeof raw !== "string" || raw.trim().length === 0) {
    fail(`第 ${index + 1} 个 image 块缺少 data（base64 或 data URL）`);
  }
  const comma = raw.startsWith("data:") ? raw.indexOf(",") : -1;
  const base64 = comma >= 0 ? raw.slice(comma + 1) : raw;
  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  const approximateBytes = Math.floor((base64.length * 3) / 4) - padding;
  if (approximateBytes > MAX_IMAGE_BYTES) {
    fail(`第 ${index + 1} 个 image 块超过单张图片 20MB 限制`);
  }
  return { ...block };
}

function normalizeBlock(value: unknown, index: number): Record<string, unknown> {
  if (!isRecord(value)) fail(`blocks[${index}] 必须是对象`);
  const type = typeof value.type === "string" ? value.type : "";
  if (!BLOCK_TYPES.has(type)) {
    fail(`blocks[${index}] 的 type 不支持：${type || "（空）"}`);
  }
  if (type === "image") {
    const normalized = normalizeImageBlock(value, index);
    const alt = normalized.alt;
    if (alt !== undefined && typeof alt !== "string") delete normalized.alt;
    return normalized;
  }
  if (type === "table") {
    const headers = value.headers ?? value.header;
    if (headers !== undefined && !Array.isArray(headers)) fail(`blocks[${index}].headers 必须是数组`);
    if (Array.isArray(headers) && headers.length > MAX_COLUMNS) {
      fail(`blocks[${index}] 的表格列数超过 ${MAX_COLUMNS}`);
    }
    const rows = value.rows ?? [];
    if (!Array.isArray(rows)) fail(`blocks[${index}].rows 必须是二维数组`);
    if (rows.length > 200) fail(`blocks[${index}] 的表格行数超过 200`);
    for (const row of rows) {
      if (!Array.isArray(row)) fail(`blocks[${index}].rows 的每一项必须是数组`);
      if (row.length > MAX_COLUMNS) fail(`blocks[${index}] 的表格列数超过 ${MAX_COLUMNS}`);
    }
    return { ...value, rows };
  }
  if (type === "formula") {
    const hasFormula =
      (typeof value.formula === "string" && value.formula.trim().length > 0) ||
      (typeof value.starmath === "string" && value.starmath.trim().length > 0) ||
      (typeof value.math === "string" && value.math.trim().length > 0) ||
      (typeof value.latex === "string" && value.latex.trim().length > 0);
    if (!hasFormula) fail(`blocks[${index}] 的 formula 块缺少 formula/latex`);
    return { ...value };
  }
  if (type === "list") {
    const items = value.items;
    if (!Array.isArray(items)) fail(`blocks[${index}].items 必须是数组`);
    if (items.length > 500) fail(`blocks[${index}] 的列表项超过 500 条`);
    return { ...value, items };
  }
  if (type === "heading") {
    const level = Number(value.level ?? 1);
    if (!Number.isFinite(level)) fail(`blocks[${index}].level 必须是数字`);
    return { ...value, level: Math.min(10, Math.max(1, Math.round(level))) };
  }
  if (type === "toc" && value.levels !== undefined) {
    const levels = Number(value.levels);
    if (!Number.isFinite(levels)) delete value.levels;
  }
  return { ...value };
}

function normalizeCellValue(value: unknown, index: number): unknown {
  if (value === null || value === undefined) return "";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (isRecord(value)) {
    const hasFormula = typeof value.formula === "string" && value.formula.trim().length > 0;
    const hasText = typeof value.text === "string";
    const hasValue =
      Object.prototype.hasOwnProperty.call(value, "value") &&
      (typeof value.value === "string" ||
        typeof value.value === "number" ||
        typeof value.value === "boolean" ||
        value.value === null ||
        value.value === undefined);
    if (hasFormula || hasText || hasValue) {
      return { ...value };
    }
  }
  fail(`sheets[${index}] 的单元格值不支持`);
}

function normalizeSheet(value: unknown, index: number): Record<string, unknown> {
  if (!isRecord(value)) fail(`sheets[${index}] 必须是对象`);
  const rows = value.rows ?? [];
  if (!Array.isArray(rows)) fail(`sheets[${index}].rows 必须是二维数组`);
  if (rows.length > MAX_ROWS) fail(`sheets[${index}] 的行数超过 ${MAX_ROWS}`);
  const normalizedRows = rows.map((row, rowIndex) => {
    if (!Array.isArray(row)) fail(`sheets[${index}].rows[${rowIndex}] 必须是数组`);
    if (row.length > MAX_COLUMNS) fail(`sheets[${index}] 的列数超过 ${MAX_COLUMNS}`);
    return row.map((cell) => normalizeCellValue(cell, index));
  });
  return {
    ...value,
    name: typeof value.name === "string" && value.name.trim() ? value.name.trim() : `Sheet${index + 1}`,
    rows: normalizedRows,
  };
}

/**
 * Validates the declarative rich-document schema before it crosses the native
 * bridge. Only data is accepted; the Python side interprets a fixed schema.
 */
export function normalizeRichDocumentSpec(input: unknown): RichDocumentSpec {
  if (!isRecord(input)) fail("document 必须是对象");
  const spec: RichDocumentSpec = { ...input };
  if (spec.title !== undefined && typeof spec.title !== "string") delete spec.title;
  if (spec.kind !== undefined) {
    const kind = String(spec.kind).toLowerCase();
    if (kind !== "writer" && kind !== "calc") fail(`document.kind 不支持：${String(spec.kind)}`);
    spec.kind = kind;
  }
  if (spec.style !== undefined) {
    if (!isRecord(spec.style)) fail("document.style 必须是对象");
    spec.style = { ...spec.style };
  }
  if (spec.page !== undefined) {
    if (!isRecord(spec.page)) fail("document.page 必须是对象");
    spec.page = { ...spec.page };
  }
  if (spec.properties !== undefined) {
    if (!isRecord(spec.properties)) fail("document.properties 必须是对象");
    spec.properties = { ...spec.properties };
  }
  if (spec.blocks !== undefined) {
    if (!Array.isArray(spec.blocks)) fail("document.blocks 必须是数组");
    if (spec.blocks.length > MAX_BLOCKS) fail(`document.blocks 最多 ${MAX_BLOCKS} 个`);
    spec.blocks = spec.blocks.map((block, index) => normalizeBlock(block, index));
  }
  if (spec.sheets !== undefined) {
    if (!Array.isArray(spec.sheets)) fail("document.sheets 必须是数组");
    if (spec.sheets.length > MAX_SHEETS) fail(`document.sheets 最多 ${MAX_SHEETS} 个`);
    spec.sheets = spec.sheets.map((sheet, index) => normalizeSheet(sheet, index));
  }
  const blocks = Array.isArray(spec.blocks) ? spec.blocks : [];
  const sheets = Array.isArray(spec.sheets) ? spec.sheets : [];
  if (!spec.kind) spec.kind = sheets.length > 0 || blocks.length === 0 ? "calc" : "writer";
  if (spec.kind === "writer" && blocks.length === 0 && typeof spec.content !== "string") {
    fail("document 为 writer 时至少需要 blocks 或 content");
  }
  if (spec.kind === "calc" && sheets.length === 0) fail("document 为 calc 时至少需要 sheets");
  return spec;
}

function mimeForFormat(format: RichComposeFormat): string {
  switch (format) {
    case "pdf":
      return "application/pdf";
    case "xlsx":
      return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    case "csv":
      return "text/csv";
    default:
      return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  }
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = window.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export async function composeRichDocument(options: {
  format: RichComposeFormat;
  fileName?: string;
  title?: string;
  spec: unknown;
}): Promise<RenderedExport> {
  const spec = normalizeRichDocumentSpec(options.spec);
  if (options.title && !spec.title) spec.title = options.title;
  if (options.format === "xlsx" || options.format === "csv") {
    if (!spec.kind) spec.kind = "calc";
    if (spec.kind !== "calc") fail("表格格式需要使用 kind=calc 的 document");
  } else if (spec.kind !== "writer") {
    fail("文档格式需要使用 kind=writer 的 document");
  }
  const requestedName = options.fileName?.trim() || options.title?.trim() || "document";
  const result = await LumeExtensions.composeWithOffice({
    specJson: JSON.stringify(spec),
    format: options.format,
    fileName: requestedName,
  });
  if (!result?.ok || typeof result.base64 !== "string" || result.base64.length === 0) {
    fail(result?.output?.trim() || "LibreOffice 文档合成失败");
  }
  const bytes = base64ToBytes(result.base64);
  let name = typeof result.fileName === "string" && result.fileName.trim() ? result.fileName.trim() : requestedName;
  const suffix = `.${options.format}`;
  if (!name.toLowerCase().endsWith(suffix)) name += suffix;
  return {
    bytes,
    extension: options.format as ExportFormat,
    mime: result.mime || mimeForFormat(options.format),
    name,
  };
}
