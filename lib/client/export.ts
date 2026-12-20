import { Capacitor } from "@capacitor/core";
import {
  AlignmentType,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";
import PptxGenJS from "pptxgenjs";
import * as XLSX from "xlsx";

export type ExportFormat = "txt" | "md" | "docx" | "xlsx" | "pptx" | "pdf" | "csv";

export type ExportAlign = "left" | "center" | "right" | "justify";

export interface ExportStyle {
  titleAlign?: ExportAlign;
  bodyAlign?: ExportAlign;
  fontFamily?: string;
  fontSizePt?: number;
  titleFontSizePt?: number;
}

export interface ExportTable {
  name?: string;
  rows: Array<Array<string | number | boolean | null>>;
}

export interface ExportSlide {
  title?: string;
  bullets?: string[];
  content?: string;
}

export interface ExportInput {
  format?: ExportFormat;
  title?: string;
  fileName?: string;
  content?: string;
  sheets?: ExportTable[];
  slides?: ExportSlide[];
  style?: ExportStyle;
}

export interface RenderedExport {
  bytes: Uint8Array;
  extension: ExportFormat;
  mime: string;
  name: string;
}

export interface SaveExportResult {
  location: string;
  native: boolean;
}

interface MarkdownTable {
  headers: string[];
  rows: string[][];
}

const FORMAT_EXTENSIONS: Record<ExportFormat, string> = {
  txt: "txt",
  md: "md",
  docx: "docx",
  xlsx: "xlsx",
  pptx: "pptx",
  pdf: "pdf",
  csv: "csv",
};

const EXTENSION_FORMATS: Record<string, ExportFormat> = {
  txt: "txt",
  text: "txt",
  md: "md",
  markdown: "md",
  docx: "docx",
  xlsx: "xlsx",
  pptx: "pptx",
  pdf: "pdf",
  csv: "csv",
};

const HEADING_LEVELS: Record<number, (typeof HeadingLevel)[keyof typeof HeadingLevel]> = {
  1: HeadingLevel.HEADING_1,
  2: HeadingLevel.HEADING_2,
  3: HeadingLevel.HEADING_3,
  4: HeadingLevel.HEADING_4,
  5: HeadingLevel.HEADING_5,
  6: HeadingLevel.HEADING_6,
};

function fileMimeForExtension(extension: string): string {
  switch (extension.toLowerCase()) {
    case "txt":
      return "text/plain; charset=utf-8";
    case "md":
    case "markdown":
      return "text/markdown; charset=utf-8";
    case "docx":
      return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    case "xlsx":
      return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    case "pptx":
      return "application/vnd.openxmlformats-officedocument.presentationml.presentation";
    case "pdf":
      return "application/pdf";
    case "csv":
      return "text/csv; charset=utf-8";
    default:
      return "application/octet-stream";
  }
}

export function sanitizeDownloadName(raw: string): string {
  const base = raw.split(/[\\/]/).pop() || "";
  const cleaned = base
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/["<>|:*?]/g, "_")
    .trim()
    .slice(0, 120);
  return cleaned || "lume-file";
}

function normalizeNewlines(value: string): string {
  return value.replace(/\r\n?/g, "\n");
}

const EXPORT_ALIGNMENTS: ExportAlign[] = ["left", "center", "right", "justify"];

/** Normalise user/tool supplied typography options into a safe, bounded style. */
export function normalizeExportStyle(value: unknown): ExportStyle {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const raw = value as Record<string, unknown>;
  const style: ExportStyle = {};
  for (const key of ["titleAlign", "bodyAlign"] as const) {
    const align = raw[key];
    if (typeof align === "string" && EXPORT_ALIGNMENTS.includes(align as ExportAlign)) {
      style[key] = align as ExportAlign;
    }
  }
  if (typeof raw.fontFamily === "string") {
    const font = raw.fontFamily.trim().slice(0, 60);
    if (font) style.fontFamily = font;
  }
  for (const key of ["fontSizePt", "titleFontSizePt"] as const) {
    const size = raw[key];
    if (typeof size === "number" && Number.isFinite(size)) {
      const min = key === "fontSizePt" ? 8 : 10;
      const max = key === "fontSizePt" ? 24 : 48;
      style[key] = Math.max(min, Math.min(max, Math.round(size * 2) / 2));
    }
  }
  return style;
}

function docxAlignment(align: ExportAlign | undefined) {
  if (align === "center") return AlignmentType.CENTER;
  if (align === "right") return AlignmentType.RIGHT;
  if (align === "justify") return AlignmentType.BOTH;
  return AlignmentType.LEFT;
}

function splitTableRow(line: string): string[] {
  let value = line.trim();
  if (value.startsWith("|")) value = value.slice(1);
  if (value.endsWith("|")) value = value.slice(0, -1);
  return value.split("|").map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  const cells = splitTableRow(line);
  return (
    cells.length > 0 &&
    cells.every((cell) => /^:?-{1,}:?$/.test(cell.replace(/\s+/g, "")))
  );
}

function looksLikeTableStart(lines: string[], index: number): boolean {
  return (
    lines[index]?.includes("|") &&
    index + 1 < lines.length &&
    lines[index + 1]?.includes("-") &&
    isTableSeparator(lines[index + 1])
  );
}

function parseMarkdownTables(content: string): MarkdownTable[] {
  const lines = normalizeNewlines(content).split("\n");
  const tables: MarkdownTable[] = [];
  for (let index = 0; index < lines.length - 1; index += 1) {
    if (!lines[index].includes("|") || !isTableSeparator(lines[index + 1])) continue;
    const headers = splitTableRow(lines[index]);
    if (headers.every((cell) => !cell)) continue;
    const rows: string[][] = [];
    let cursor = index + 2;
    while (cursor < lines.length && lines[cursor].includes("|") && lines[cursor].trim()) {
      if (isTableSeparator(lines[cursor])) {
        cursor += 1;
        continue;
      }
      const row = splitTableRow(lines[cursor]);
      if (row.length > 0) {
        while (row.length < headers.length) row.push("");
        rows.push(row.slice(0, Math.max(headers.length, row.length)));
      }
      cursor += 1;
    }
    tables.push({ headers, rows });
    index = cursor - 1;
  }
  return tables;
}

function markdownToPlainLines(content: string): string[] {
  const source = normalizeNewlines(content);
  const lines = source.split("\n");
  const out: string[] = [];
  let inCode = false;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (/^\s*```/.test(line)) {
      inCode = !inCode;
      continue;
    }
    if (inCode) {
      out.push(line);
      continue;
    }
    if (looksLikeTableStart(lines, index)) {
      const table = parseMarkdownTables(lines.slice(index).join("\n"))[0];
      if (table) {
        out.push(table.headers.join("\t"));
        for (const row of table.rows) out.push(row.join("\t"));
        let cursor = index + 2;
        while (cursor < lines.length && lines[cursor].includes("|") && lines[cursor].trim()) cursor += 1;
        index = cursor - 1;
        continue;
      }
    }
    const text = line
      .replace(/^#{1,6}\s+/, "")
      .replace(/^\s*>\s?/, "")
      .replace(/^\s*[-*+]\s+/, "• ")
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1 ($2)")
      .replace(/(\*\*|__)(.*?)\1/g, "$2")
      .replace(/`([^`]+)`/g, "$1")
      .replace(/(?<!\*)\*(?!\s)([^*]+?)\*(?!\*)/g, "$1")
      .replace(/_(?!\s)([^_]+?)_(?!_)/g, "$1")
      .trimEnd();
    if (text.trim()) out.push(text);
    else if (out.length > 0 && out[out.length - 1] !== "") out.push("");
  }
  return out;
}

function markdownToPlainText(content: string): string {
  return markdownToPlainLines(content).join("\n").replace(/\n{3,}/g, "\n\n").trimEnd();
}

function markdownToDocxRuns(
  text: string,
  typography: { font?: string; size?: number } = {},
): TextRun[] {
  const tokens = text.split(/(\*\*[^*]+\*\*|__[^_]+__|`[^`]+`|\[[^\]]+\]\([^)]+\)|(?<!\*)\*[^*\n]+\*(?!\*))/g);
  const runs: TextRun[] = [];
  const defaultFont = typography.font || "Arial";
  const defaultSize = typography.size ?? 22;
  for (const token of tokens) {
    if (!token) continue;
    if (/^\*\*[\s\S]+\*\*$/.test(token) || /^__[\s\S]+__$/.test(token)) {
      runs.push(
        new TextRun({ text: token.slice(2, -2), bold: true, font: defaultFont, size: defaultSize }),
      );
      continue;
    }
    if (/^`[\s\S]+`$/.test(token)) {
      runs.push(new TextRun({ text: token.slice(1, -1), font: "Consolas", size: defaultSize }));
      continue;
    }
    const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
    if (link) {
      runs.push(new TextRun({ text: link[1], style: "Hyperlink", font: defaultFont, size: defaultSize }));
      if (link[2] && link[2] !== link[1]) {
        runs.push(
          new TextRun({ text: ` (${link[2]})`, color: "6B7280", font: defaultFont, size: Math.min(defaultSize, 18) }),
        );
      }
      continue;
    }
    if (/^\*[\s\S]+\*$/.test(token)) {
      runs.push(
        new TextRun({ text: token.slice(1, -1), italics: true, font: defaultFont, size: defaultSize }),
      );
      continue;
    }
    runs.push(new TextRun({ text: token, font: defaultFont, size: defaultSize }));
  }
  return runs.length > 0
    ? runs
    : [new TextRun({ text, font: defaultFont, size: defaultSize })];
}

function tableRowsToDocx(
  table: MarkdownTable,
  typography: { font?: string; size?: number } = {},
): Table {
  const allRows = [table.headers, ...table.rows];
  const columnCount = Math.max(...allRows.map((row) => row.length), 1);
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: allRows.map(
      (row) =>
        new TableRow({
          children: Array.from({ length: columnCount }, (_, column) => {
            const value = row[column] ?? "";
            return new TableCell({
              children: [
                new Paragraph({
                  alignment: docxAlignment(undefined),
                  children: markdownToDocxRuns(value, typography),
                }),
              ],
            });
          }),
        }),
    ),
  });
}

async function markdownToDocx(
  content: string,
  title?: string,
  style?: ExportStyle,
): Promise<Uint8Array> {
  const safeStyle = normalizeExportStyle(style);
  const font = safeStyle.fontFamily || "Arial";
  const fontSize = Math.round((safeStyle.fontSizePt ?? 11) * 2);
  const titleSize = Math.round((safeStyle.titleFontSizePt ?? 18) * 2);
  const bodyAlign = docxAlignment(safeStyle.bodyAlign);
  const titleAlign = docxAlignment(safeStyle.titleAlign);
  const typography = { font, size: fontSize };
  const lines = normalizeNewlines(content).split("\n");
  const children: Array<Paragraph | Table> = [];
  let inCode = false;
  let codeLines: string[] = [];

  const flushCode = () => {
    for (const line of codeLines) {
      children.push(
        new Paragraph({
          alignment: AlignmentType.LEFT,
          children: [new TextRun({ text: line || " ", font: "Consolas", size: 18 })],
        }),
      );
    }
    codeLines = [];
  };

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (/^\s*```/.test(line)) {
      if (inCode) flushCode();
      inCode = !inCode;
      continue;
    }
    if (inCode) {
      codeLines.push(line);
      continue;
    }
    if (looksLikeTableStart(lines, index)) {
      let cursor = index + 2;
      while (cursor < lines.length && lines[cursor].includes("|") && lines[cursor].trim()) cursor += 1;
      const table = parseMarkdownTables(lines.slice(index, cursor).join("\n"))[0];
      if (table) {
        children.push(tableRowsToDocx(table, typography));
        index = cursor - 1;
        continue;
      }
    }
    if (!line.trim()) {
      children.push(new Paragraph({ text: "", alignment: bodyAlign }));
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      const headingSize =
        heading[1].length === 1
          ? titleSize
          : Math.max(fontSize, Math.round(titleSize * 0.8));
      children.push(
        new Paragraph({
          heading: HEADING_LEVELS[heading[1].length] ?? HeadingLevel.HEADING_6,
          alignment: titleAlign,
          children: markdownToDocxRuns(heading[2], {
            font,
            size: headingSize,
          }),
        }),
      );
      continue;
    }
    if (/^\s*(---+|\*\*\*+|___+)\s*$/.test(line)) {
      children.push(
        new Paragraph({
          children: [new TextRun({ text: "────────────────────────", color: "D1D5DB", font, size: fontSize })],
          alignment: AlignmentType.CENTER,
        }),
      );
      continue;
    }
    const bullet = /^\s*[-*+]\s+(.*)$/.exec(line);
    if (bullet) {
      children.push(
        new Paragraph({
          bullet: { level: 0 },
          alignment: bodyAlign,
          children: markdownToDocxRuns(bullet[1], typography),
        }),
      );
      continue;
    }
    const numbered = /^\s*(\d+)[.)]\s+(.*)$/.exec(line);
    if (numbered) {
      children.push(
        new Paragraph({
          alignment: bodyAlign,
          children: [
            new TextRun({ text: `${numbered[1]}. `, bold: true, font, size: fontSize }),
            ...markdownToDocxRuns(numbered[2], typography),
          ],
        }),
      );
      continue;
    }
    if (/^\s*>\s?/.test(line)) {
      children.push(
        new Paragraph({
          alignment: bodyAlign,
          children: markdownToDocxRuns(line.replace(/^\s*>\s?/, ""), typography),
          style: "Quote",
        }),
      );
      continue;
    }
    children.push(
      new Paragraph({
        alignment: bodyAlign,
        children: markdownToDocxRuns(line, typography),
      }),
    );
  }
  if (inCode) flushCode();

  const trimmedTitle = title?.trim();
  if (trimmedTitle) {
    const firstText = lines.find((line) => line.trim())?.trim() ?? "";
    const headingMatch = /^#{1,6}\s+(.*)$/.exec(firstText);
    const firstHeading = headingMatch ? headingMatch[1].trim() : firstText.replace(/\*\*/g, "").trim();
    if (firstHeading !== trimmedTitle.replace(/\*\*/g, "").trim()) {
      children.unshift(
        new Paragraph({
          heading: HeadingLevel.HEADING_1,
          alignment: titleAlign,
          children: [new TextRun({ text: trimmedTitle, bold: true, font, size: titleSize })],
        }),
      );
    }
  }

  const document = new Document({
    styles: {
      default: {
        document: {
          run: { font, size: fontSize, color: "1F2937" },
          paragraph: { alignment: bodyAlign, spacing: { after: 120, line: 300 } },
        },
      },
    },
    sections: [
      {
        properties: {
          page: {
            margin: { top: 900, right: 900, bottom: 900, left: 900 },
          },
        },
        children,
      },
    ],
  });
  const blob = await Packer.toBlob(document);
  return new Uint8Array(await blob.arrayBuffer());
}

function safeSheetName(value: string, index: number, used: Set<string>): string {
  let name = (value || `工作表${index + 1}`).replace(/[[\]:*?/\\]/g, " ").trim().slice(0, 31);
  if (!name) name = `工作表${index + 1}`;
  let candidate = name;
  let suffix = 2;
  while (used.has(candidate.toLowerCase())) {
    const tail = ` (${suffix})`;
    candidate = `${name.slice(0, 31 - tail.length)}${tail}`;
    suffix += 1;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

function normalizeCellForSheet(value: unknown): string | number | boolean | null {
  if (typeof value === "number" || typeof value === "boolean" || value === null) return value;
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (/^-?(0|[1-9]\d*)(\.\d+)?$/.test(trimmed) && trimmed.length <= 15) return Number(trimmed);
  if (/^-?(0|[1-9]\d*)\.\d+%$/.test(trimmed)) return Number(trimmed.replace("%", "")) / 100;
  return trimmed;
}

function sheetsFromMarkdown(content: string, title: string, existing?: ExportTable[]): ExportTable[] {
  if (existing && existing.length > 0) {
    return existing.map((sheet, index) => ({
      name: safeSheetName(sheet.name || `工作表${index + 1}`, index, new Set()),
      rows: sheet.rows.map((row) => row.map((cell) => normalizeCellForSheet(cell))),
    }));
  }
  const tables = parseMarkdownTables(content);
  const sheets: ExportTable[] = [];
  if (tables.length > 0) {
    tables.forEach((table, index) => {
      sheets.push({
        name: `表格${index + 1}`,
        rows: [table.headers, ...table.rows],
      });
    });
    const plain = markdownToPlainLines(content).filter((line) => line.trim());
    if (plain.length > 0) {
      sheets.unshift({
        name: "正文",
        rows: [[title || "内容"], ...plain.map((line) => [line])],
      });
    }
    return sheets;
  }
  const textRows: Array<Array<string | number | boolean | null>> = [];
  if (title) textRows.push([title]);
  for (const line of markdownToPlainLines(content)) {
    textRows.push([line]);
  }
  if (textRows.length === 0) textRows.push(["（无内容）"]);
  sheets.push({ name: "正文", rows: textRows });
  return sheets;
}

function workbookFromTables(sheets: ExportTable[]): Uint8Array {
  const workbook = XLSX.utils.book_new();
  const used = new Set<string>();
  sheets.forEach((sheet, index) => {
    const name = safeSheetName(sheet.name || `工作表${index + 1}`, index, used);
    const rows = sheet.rows.length > 0 ? sheet.rows : [[""]];
    const worksheet = XLSX.utils.aoa_to_sheet(rows);
    const widths: Array<{ wch: number }> = [];
    const columnCount = Math.max(...rows.map((row) => row.length), 1);
    for (let column = 0; column < columnCount; column += 1) {
      const maxLength = rows.reduce((longest, row) => {
        const value = row[column];
        return Math.max(longest, String(value ?? "").length);
      }, 4);
      widths.push({ wch: Math.min(Math.max(maxLength + 2, 8), 60) });
    }
    worksheet["!cols"] = widths;
    XLSX.utils.book_append_sheet(workbook, worksheet, name);
  });
  const output = XLSX.write(workbook, { type: "array", bookType: "xlsx" }) as ArrayBuffer | Uint8Array;
  return output instanceof Uint8Array ? output : new Uint8Array(output);
}

function csvCell(value: string | number | boolean | null | undefined): string {
  const text = value === null || value === undefined ? "" : String(value);
  return /[",\r\n]|^\s|\s$/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function csvFromTables(sheets: ExportTable[]): Uint8Array {
  const safeSheets = sheets.length > 0 ? sheets : [{ name: "Sheet1", rows: [[""]] }];
  const blocks = safeSheets.map((sheet, index) => {
    const rows = sheet.rows.length > 0 ? sheet.rows : [[""]];
    const body = rows.map((row) => row.map((cell) => csvCell(cell)).join(",")).join("\r\n");
    if (safeSheets.length > 1) {
      return `# 工作表：${sheet.name || `Sheet${index + 1}`}\r\n${body}`;
    }
    return body;
  });
  // UTF-8 BOM helps Excel detect Chinese characters correctly.
  return new TextEncoder().encode(`\uFEFF${blocks.join("\r\n\r\n")}\r\n`);
}

interface SlideSection {
  title: string;
  bullets: string[];
}

function deriveSlides(title: string, content: string, existing?: ExportSlide[]): SlideSection[] {
  if (existing && existing.length > 0) {
    return existing
      .map((slide) => {
        const bullets = [...(slide.bullets ?? [])];
        if (slide.content) {
          bullets.push(...markdownToPlainLines(slide.content).filter((line) => line.trim()));
        }
        return { title: slide.title?.trim() || title || "幻灯片", bullets };
      })
      .filter((slide) => slide.title || slide.bullets.length > 0);
  }

  const lines = normalizeNewlines(content).split("\n");
  const sections: SlideSection[] = [];
  let current: SlideSection = { title: title || "内容", bullets: [] };
  let preamble: string[] = [];
  let inPreamble = true;
  let inCode = false;

  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      inCode = !inCode;
      continue;
    }
    if (inCode) {
      if (line.trim()) (inPreamble ? preamble : current.bullets).push(line.trim());
      continue;
    }
    const heading = /^(#{1,6})\s+(.+)$/.exec(line);
    if (heading) {
      if (current.bullets.length > 0) sections.push(current);
      current = { title: markdownToPlainText(heading[2]) || title || "内容", bullets: [] };
      inPreamble = false;
      continue;
    }
    if (!line.trim()) continue;
    if (/^\s*[-*+]\s+/.test(line) || /^\s*\d+[.)]\s+/.test(line)) {
      const value = markdownToPlainText(line).trim();
      if (value) (inPreamble ? preamble : current.bullets).push(value);
      continue;
    }
    const value = markdownToPlainText(line).trim();
    if (value) {
      if (/^\|/.test(line)) continue;
      (inPreamble ? preamble : current.bullets).push(value);
    }
  }
  if (current.bullets.length > 0 || sections.length === 0) sections.push(current);

  if (preamble.length > 0) {
    const intro: SlideSection = { title: title || "概览", bullets: preamble };
    return [intro, ...sections];
  }
  return sections;
}

function slideBulletChunks(bullets: string[], maxPerSlide = 7): string[][] {
  if (bullets.length === 0) return [[]];
  const chunks: string[][] = [];
  for (let index = 0; index < bullets.length; index += maxPerSlide) {
    chunks.push(bullets.slice(index, index + maxPerSlide));
  }
  return chunks;
}

async function markdownToPptx(input: ExportInput): Promise<Uint8Array> {
  const pptx = new PptxGenJS();
  const style = normalizeExportStyle(input.style);
  const fontFace = style.fontFamily || "Microsoft YaHei";
  const titleAlign =
    style.titleAlign === "right" ? "right" : style.titleAlign === "center" ? "center" : "left";
  const bodyAlign =
    style.bodyAlign === "justify" ? "justify" : style.bodyAlign || "left";
  pptx.layout = "LAYOUT_WIDE";
  pptx.author = "Lume";
  pptx.title = input.title || "Lume 导出";
  pptx.theme = {
    headFontFace: fontFace,
    bodyFontFace: fontFace,
  };

  const title = input.title?.trim() || "Lume 导出";
  const sections = deriveSlides(title, input.content ?? "", input.slides);

  const titleSlide = pptx.addSlide();
  titleSlide.background = { color: "F7F5FF" };
  titleSlide.addText(title, {
    x: 0.8,
    y: 2.1,
    w: 11.7,
    h: 1.2,
    fontSize: 38,
    bold: true,
    color: "1F2937",
    fontFace,
    align: titleAlign,
    breakLine: false,
  });
  titleSlide.addText("由 Lume 导出", {
    x: 0.8,
    y: 3.4,
    w: 11.7,
    h: 0.5,
    fontSize: 15,
    color: "6B7280",
    fontFace,
    align: titleAlign,
  });
  titleSlide.addShape("rect", {
    x: 0.8,
    y: 1.8,
    w: 1.2,
    h: 0.12,
    line: { color: "7D6CFC", transparency: 100 },
    fill: { color: "7D6CFC" },
  });

  for (const section of sections) {
    const chunks = slideBulletChunks(section.bullets);
    chunks.forEach((chunk, chunkIndex) => {
      const slide = pptx.addSlide();
      slide.background = { color: "FFFFFF" };
      slide.addShape("rect", {
        x: 0,
        y: 0,
        w: 13.333,
        h: 0.16,
        line: { color: "7D6CFC", transparency: 100 },
        fill: { color: "7D6CFC" },
      });
      slide.addText(chunkIndex === 0 ? section.title : `${section.title}（续）`, {
        x: 0.6,
        y: 0.45,
        w: 12.1,
        h: 0.8,
        fontSize: 28,
        bold: true,
        color: "1F2937",
        fontFace,
        align: titleAlign,
      });
      if (chunk.length > 0) {
        slide.addText(
          chunk.map((text) => ({
            text,
            options: { bullet: true, fontSize: 19, color: "374151", breakLine: true },
          })),
          {
            x: 0.8,
            y: 1.45,
            w: 11.7,
            h: 5.5,
            valign: "top",
            fontFace,
            align: bodyAlign,
            fit: "shrink",
          },
        );
      } else {
        slide.addText("（本页没有更多内容）", {
          x: 0.8,
          y: 1.6,
          w: 11.7,
          h: 1,
          fontSize: 18,
          color: "9CA3AF",
          fontFace,
        });
      }
    });
  }

  const data = (await pptx.write({ outputType: "blob" })) as Blob | ArrayBuffer | Uint8Array;
  if (data instanceof Blob) return new Uint8Array(await data.arrayBuffer());
  if (data instanceof Uint8Array) return data;
  return new Uint8Array(data);
}

function safeBaseName(value: string | undefined, fallback: string): string {
  const base = (value || fallback)
    .split(/[\\/]/)
    .pop()!
    .replace(/\.[A-Za-z0-9]+$/, "")
    .replace(/[\u0000-\u001f\u007f<>:"|?*]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/g, "");
  return base.slice(0, 80) || fallback;
}

function resolveFormat(input: ExportInput): ExportFormat {
  if (input.format && FORMAT_EXTENSIONS[input.format]) return input.format;
  if (input.fileName) {
    const match = /\.([A-Za-z0-9]+)$/.exec(input.fileName);
    const format = match ? EXTENSION_FORMATS[match[1].toLowerCase()] : undefined;
    if (format) return format;
  }
  throw new Error("请选择要导出的文件格式。");
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

/**
 * High-fidelity PDF export: convert the document to an Office format first,
 * then let the LibreOffice plugin (when installed) render the PDF. Returns
 * null when the plugin is unavailable or the conversion fails so the caller
 * can fall back to the built-in PDF renderer.
 */
async function renderPdfWithOfficePlugin(
  input: ExportInput,
  title: string,
  content: string,
): Promise<Uint8Array | null> {
  try {
    const { LumeExtensions, OFFICE_PLUGIN_ID, isPluginActive } = await import("@/lib/client/extensions");
    const { plugins } = await LumeExtensions.listInstalled();
    if (!isPluginActive(plugins.find((plugin) => plugin.id === OFFICE_PLUGIN_ID))) return null;

    let source: Uint8Array;
    let inputName: string;
    if (content.trim()) {
      source = await markdownToDocx(content, title, input.style);
      inputName = "lume-export.docx";
    } else if (input.sheets && input.sheets.length > 0) {
      source = workbookFromTables(sheetsFromMarkdown(content, title, input.sheets));
      inputName = "lume-export.xlsx";
    } else if (input.slides && input.slides.length > 0) {
      source = await markdownToPptx({ ...input, format: "pptx", title, content });
      inputName = "lume-export.pptx";
    } else {
      return null;
    }

    const converted = await LumeExtensions.convertWithOffice({
      inputName,
      inputBase64: await bytesToBase64(source),
      target: "pdf",
    });
    if (!converted.ok || !converted.base64) return null;
    return base64ToBytes(converted.base64);
  } catch {
    return null;
  }
}

export async function renderExport(input: ExportInput): Promise<RenderedExport> {
  const format = resolveFormat(input);
  const title = input.title?.trim() || "";
  const content = input.content ?? "";
  if (!content && !input.sheets && !input.slides) {
    throw new Error("没有可导出的内容。");
  }
  let bytes: Uint8Array;

  if (format === "txt") {
    bytes = new TextEncoder().encode(markdownToPlainText(content));
  } else if (format === "md") {
    bytes = new TextEncoder().encode(content);
  } else if (format === "docx") {
    bytes = await markdownToDocx(content, title, input.style);
  } else if (format === "xlsx") {
    bytes = workbookFromTables(sheetsFromMarkdown(content, title, input.sheets));
  } else if (format === "pptx") {
    bytes = await markdownToPptx({ ...input, format, title, content });
  } else if (format === "csv") {
    bytes = csvFromTables(sheetsFromMarkdown(content, title, input.sheets));
  } else if (format === "pdf") {
    if (!Capacitor.isNativePlatform()) {
      throw new Error("PDF 导出需要在 Lume App 内使用（由本机排版生成）。");
    }
    let officeBytes: Uint8Array | null = null;
    try {
      officeBytes = await renderPdfWithOfficePlugin(input, title, content);
    } catch {
      officeBytes = null;
    }
    if (officeBytes) {
      bytes = officeBytes;
    } else {
      const { LumeFiles } = await import("@/lib/client/files");
      const style = normalizeExportStyle(input.style);
      const pdfAlign = (value: ExportAlign | undefined) =>
        value === "center" || value === "right" ? value : "left";
      const rendered = await LumeFiles.renderPdfBase64({
        title,
        content: markdownToPlainText(content),
        fontSize: style.fontSizePt,
        align: pdfAlign(style.bodyAlign),
        titleAlign: pdfAlign(style.titleAlign),
      });
      bytes = base64ToBytes(rendered.base64);
    }
  } else {
    throw new Error("不支持的文件格式。");
  }

  const extension = FORMAT_EXTENSIONS[format];
  const baseName = safeBaseName(input.fileName || title, "Lume 导出");
  const name = sanitizeDownloadName(
    input.fileName && /\.[A-Za-z0-9]+$/.test(input.fileName)
      ? input.fileName
      : `${baseName}.${extension}`,
  );
  return {
    bytes,
    extension: format,
    mime: fileMimeForExtension(extension),
    name,
  };
}

function bytesToBase64(bytes: Uint8Array): Promise<string> {
  const blob = new Blob([bytes as unknown as BlobPart]);
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const value = typeof reader.result === "string" ? reader.result : "";
      const comma = value.indexOf(",");
      resolve(comma >= 0 ? value.slice(comma + 1) : "");
    };
    reader.onerror = () => reject(new Error("读取导出文件失败。"));
    reader.readAsDataURL(blob);
  });
}

export async function saveExportFile(file: RenderedExport): Promise<SaveExportResult> {
  if (Capacitor.isNativePlatform()) {
    const { LumeFiles } = await import("@/lib/client/files");
    const base64 = await bytesToBase64(file.bytes);
    const saved = await LumeFiles.saveBase64ToDownloads({
      base64,
      displayName: file.name,
      mime: file.mime,
    });
    return { location: saved.location, native: true };
  }

  const blob = new Blob([file.bytes as unknown as BlobPart], { type: file.mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = file.name;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { location: file.name, native: false };
}
