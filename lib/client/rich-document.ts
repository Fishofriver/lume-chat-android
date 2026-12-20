import {
  LumeExtensions,
  OFFICE_PLUGIN_ID,
  RUNTIME_PLUGIN_ID,
  isPluginReady,
} from "@/lib/client/extensions";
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

const TEXT_STYLE_KEYS = [
  "color",
  "text_color",
  "highlight",
  "bold",
  "italic",
  "italics",
  "underline",
  "strike",
  "strikethrough",
  "sup",
  "sub",
  "superscript",
  "subscript",
  "font",
  "font_family",
  "size",
  "font_size",
  "font_size_pt",
  "link",
  "url",
] as const;

const TEXT_STYLE_ALIASES: Record<string, string> = {
  textColor: "color",
  highlightColor: "highlight",
  fontFamily: "font_family",
  fontSize: "size",
  strikethrough: "strike",
  italics: "italic",
  superscript: "superscript",
  subscript: "subscript",
  href: "link",
};

function pickTextStyle(record: Record<string, unknown>): Record<string, unknown> {
  const style: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if (value === undefined) continue;
    if ((TEXT_STYLE_KEYS as readonly string[]).includes(key)) {
      style[key] = value;
    } else if (TEXT_STYLE_ALIASES[key]) {
      style[TEXT_STYLE_ALIASES[key]] = value;
    }
  }
  return style;
}

function hasTextStyle(style: Record<string, unknown>): boolean {
  return Object.keys(style).length > 0;
}

function mergeRuns(
  runs: unknown[],
  style: Record<string, unknown>,
): Record<string, unknown>[] {
  return runs.map((run) => {
    if (isRecord(run)) return { ...style, ...run };
    return { ...style, text: typeof run === "string" ? run : String(run ?? "") };
  });
}

function normalizeRichTableCell(
  cell: unknown,
  blockStyle: Record<string, unknown>,
): unknown {
  if (isRecord(cell)) {
    const style = { ...blockStyle, ...pickTextStyle(cell) };
    if (!hasTextStyle(style)) return cell;
    if (Array.isArray(cell.runs) && cell.runs.length > 0) {
      return { ...cell, runs: mergeRuns(cell.runs, style) };
    }
    if (typeof cell.text === "string") {
      return { ...cell, runs: [{ ...style, text: cell.text }] };
    }
    return cell;
  }
  if (!hasTextStyle(blockStyle)) return cell;
  if (typeof cell === "string" || typeof cell === "number" || typeof cell === "boolean") {
    const text = String(cell);
    return { text, runs: [{ ...blockStyle, text }] };
  }
  return cell;
}

/**
 * Models often put text formatting directly on a paragraph/heading/list item/
 * table cell instead of inside `runs`. LibreOffice only reads character styles
 * from runs, so fold those block/cell-level properties into runs here.
 */
function normalizeTextStyles(block: Record<string, unknown>): Record<string, unknown> {
  const blockStyle = pickTextStyle(block);
  if (block.type === "list" && Array.isArray(block.items)) {
    return {
      ...block,
      items: block.items.map((item) => {
        if (typeof item === "string") {
          return hasTextStyle(blockStyle)
            ? { text: item, runs: [{ ...blockStyle, text: item }] }
            : item;
        }
        if (!isRecord(item)) return item;
        const style = { ...blockStyle, ...pickTextStyle(item) };
        if (!hasTextStyle(style)) return item;
        if (Array.isArray(item.runs) && item.runs.length > 0) {
          return { ...item, runs: mergeRuns(item.runs, style) };
        }
        if (typeof item.text === "string") {
          return { ...item, runs: [{ ...style, text: item.text }] };
        }
        return item;
      }),
    };
  }

  if (block.type === "table") {
    const next = { ...block };
    const transformCells = (cells: unknown[]) =>
      cells.map((cell) => normalizeRichTableCell(cell, blockStyle));
    if (Array.isArray(block.headers)) next.headers = transformCells(block.headers);
    if (Array.isArray(block.header)) next.header = transformCells(block.header);
    if (Array.isArray(block.rows)) {
      next.rows = block.rows.map((row) =>
        Array.isArray(row) ? row.map((cell) => normalizeRichTableCell(cell, blockStyle)) : row,
      );
    }
    return next;
  }

  if (!hasTextStyle(blockStyle)) return block;

  if (block.type === "paragraph" || block.type === "heading") {
    if (Array.isArray(block.runs) && block.runs.length > 0) {
      return { ...block, runs: mergeRuns(block.runs, blockStyle) };
    }
    if (typeof block.text === "string") {
      return { ...block, runs: [{ ...blockStyle, text: block.text }] };
    }
    return block;
  }

  return block;
}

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
    return normalizeTextStyles({ ...value, rows });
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
    return normalizeTextStyles({ ...value, items });
  }
  if (type === "heading") {
    const level = Number(value.level ?? 1);
    if (!Number.isFinite(level)) fail(`blocks[${index}].level 必须是数字`);
    return normalizeTextStyles({
      ...value,
      level: Math.min(10, Math.max(1, Math.round(level))),
    });
  }
  if (type === "toc" && value.levels !== undefined) {
    const levels = Number(value.levels);
    if (!Number.isFinite(levels)) delete value.levels;
  }
  return normalizeTextStyles({ ...value });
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
  if (!(await isPluginReady(OFFICE_PLUGIN_ID))) {
    fail("办公文件插件已停用，请在「插件」页启用后再试。");
  }
  if (!(await isPluginReady(RUNTIME_PLUGIN_ID))) {
    fail("虚拟运行环境未安装或已停用，请先在「插件」页安装并启用。");
  }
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
