import "server-only";

import { createExportArtifact, extensionMatchesFormat, type ExportFormat, type ExportInput } from "@/lib/server/export";
import type { ChatFile } from "@/lib/types";

export const FILE_ARTIFACT_INSTRUCTION = `当你需要给用户一个可下载文件时，可以使用下面的文件块语法。只有确实需要交付文件时才使用，不要为了普通回答创建文件，也不要在正文中再次粘贴文件全文。

文件块必须从行首开始，以 \`\`\`lume-file:文件名.扩展名 开头，单独一行，接着是一段 JSON，最后以单独一行的 \`\`\` 结束。支持 .txt、.md、.docx、.xlsx、.pptx。JSON 格式：
- .txt/.md/.docx：{"content":"Markdown 正文"}
- .xlsx：{"sheets":[{"name":"工作表名","rows":[["姓名","分数"],["小明",95]]}]}
- .pptx：{"slides":[{"title":"页标题","bullets":["要点1","要点2"]}]}

文件名要简洁明确，例如 项目计划.docx、预算表.xlsx、周报.pptx。文件块可以放在回答末尾，但不要展示文件内容以外的解释。`;

const FILE_BLOCK_PATTERN = /^```lume-file(?::([^\n]*))?[ \t]*\r?\n([\s\S]*?)^```[ \t]*\r?$/gm;

interface RawFileBlock {
  name: string;
  body: string;
}

export function appendFileArtifactInstruction(systemPrompt: string): string {
  return `${systemPrompt}\n\n${FILE_ARTIFACT_INSTRUCTION}`.trim();
}

export function extractFileBlocks(text: string): RawFileBlock[] {
  const blocks: RawFileBlock[] = [];
  FILE_BLOCK_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = FILE_BLOCK_PATTERN.exec(text))) {
    const name = (match[1] || "").trim();
    const body = match[2] || "";
    if (body.trim()) blocks.push({ name, body });
  }
  return blocks;
}

function formatForFileName(name: string): ExportFormat | null {
  const match = /\.([A-Za-z0-9]+)$/.exec(name);
  if (!match) return null;
  const extension = match[1].toLowerCase();
  if (extension === "txt" || extension === "text") return "txt";
  if (extension === "md" || extension === "markdown") return "md";
  if (extension === "docx") return "docx";
  if (extension === "xlsx") return "xlsx";
  if (extension === "pptx") return "pptx";
  return null;
}

function extensionForFormat(format: ExportFormat): string {
  if (format === "txt" || format === "md" || format === "docx" || format === "xlsx" || format === "pptx") {
    return format;
  }
  return format;
}

async function generateBlockFile(block: RawFileBlock): Promise<ChatFile> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(block.body);
  } catch {
    throw new Error("文件块不是有效的 JSON。");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("文件块需要 JSON 对象。");
  }
  const value = parsed as Record<string, unknown>;
  const requestedName =
    block.name ||
    (typeof value.fileName === "string" ? value.fileName : "") ||
    (typeof value.name === "string" ? value.name : "");
  let format = requestedName ? formatForFileName(requestedName) : null;
  if (!format && typeof value.format === "string") {
    const raw = value.format.toLowerCase().replace(/^\./, "");
    if (raw === "txt" || raw === "md" || raw === "docx" || raw === "xlsx" || raw === "pptx") {
      format = raw;
    }
  }
  if (!format) throw new Error("文件扩展名必须是 .txt、.md、.docx、.xlsx 或 .pptx。");
  if (!requestedName) throw new Error("文件块缺少文件名。");
  if (!extensionMatchesFormat(requestedName, format)) {
    throw new Error("文件名扩展名和文件格式不一致。");
  }
  const input: ExportInput = {
    format,
    fileName: requestedName,
    content: typeof value.content === "string" ? value.content : undefined,
    sheets: Array.isArray(value.sheets) ? (value.sheets as ExportInput["sheets"]) : undefined,
    slides: Array.isArray(value.slides) ? (value.slides as ExportInput["slides"]) : undefined,
  };
  if (!input.content && !input.sheets && !input.slides) {
    throw new Error("文件块中没有文件内容。");
  }
  const artifact = await createExportArtifact(input);
  return {
    id: artifact.id,
    url: artifact.url,
    name: artifact.name || `${extensionForFormat(format)}`,
    mime: artifact.mime,
    bytes: artifact.bytes,
  };
}

export interface ArtifactGenerationResult {
  files: ChatFile[];
  warnings: string[];
}

export async function generateArtifacts(text: string): Promise<ArtifactGenerationResult> {
  const blocks = extractFileBlocks(text);
  const files: ChatFile[] = [];
  const warnings: string[] = [];
  for (const block of blocks) {
    try {
      files.push(await generateBlockFile(block));
    } catch (error) {
      warnings.push(error instanceof Error ? error.message : "文件生成失败。");
    }
  }
  return { files, warnings };
}

/**
 * Removes lume-file fences from the visible stream while preserving all other
 * text. Partial lines are held until a newline is seen so a fence split across
 * chunks cannot leak into the chat.
 */
export class FileBlockStripper {
  private pending = "";
  private inBlock = false;

  push(chunk: string): string {
    this.pending += chunk;
    let output = "";
    while (true) {
      const newline = this.pending.indexOf("\n");
      if (newline === -1) break;
      const line = this.pending.slice(0, newline);
      this.pending = this.pending.slice(newline + 1);
      const visible = this.handleLine(line);
      if (visible !== null) output += visible + "\n";
    }
    return output;
  }

  finish(): string {
    if (this.inBlock) {
      this.pending = "";
      return "";
    }
    const tail = this.pending;
    this.pending = "";
    return tail;
  }

  private handleLine(line: string): string | null {
    if (this.inBlock) {
      if (/^\s*```\s*$/.test(line)) this.inBlock = false;
      return null;
    }
    if (/^\s*```\s*lume-file(?::.*)?\s*$/.test(line)) {
      this.inBlock = true;
      return null;
    }
    return line;
  }
}
