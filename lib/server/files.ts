import "server-only";

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const DATA_DIR = process.env.LUME_DATA_DIR
  ? path.resolve(process.env.LUME_DATA_DIR)
  : path.join(process.cwd(), "data");
const FILES_DIR = path.join(DATA_DIR, "files");

const ALLOWED_EXTENSIONS = [
  "txt",
  "md",
  "markdown",
  "csv",
  "json",
  "pdf",
  "docx",
  "xlsx",
  "pptx",
  "png",
  "jpg",
  "jpeg",
  "webp",
  "gif",
  "mp3",
  "m4a",
  "wav",
  "ogg",
  "webm",
  "mp4",
  "mov",
] as const;

const EXTENSION_SET = new Set<string>(ALLOWED_EXTENSIONS);
const FILE_ID_PATTERN =
  /^(out|up)-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.([a-z0-9]+)$/i;

export interface StoredFile {
  id: string;
  url: string;
  mime: string;
  bytes: number;
}

function ensureDir(): void {
  fs.mkdirSync(FILES_DIR, { recursive: true, mode: 0o700 });
  try {
    fs.chmodSync(FILES_DIR, 0o700);
  } catch {
    /* Best-effort on filesystems without POSIX modes. */
  }
}

export function fileMimeForExtension(extension: string): string {
  switch (extension.toLowerCase()) {
    case "txt":
      return "text/plain; charset=utf-8";
    case "md":
    case "markdown":
      return "text/markdown; charset=utf-8";
    case "csv":
      return "text/csv; charset=utf-8";
    case "json":
      return "application/json; charset=utf-8";
    case "pdf":
      return "application/pdf";
    case "docx":
      return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    case "xlsx":
      return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    case "pptx":
      return "application/vnd.openxmlformats-officedocument.presentationml.presentation";
    case "png":
      return "image/png";
    case "jpg":
    case "jpeg":
      return "image/jpeg";
    case "webp":
      return "image/webp";
    case "gif":
      return "image/gif";
    case "mp3":
      return "audio/mpeg";
    case "m4a":
      return "audio/mp4";
    case "wav":
      return "audio/wav";
    case "ogg":
      return "audio/ogg";
    case "webm":
      return "video/webm";
    case "mp4":
      return "video/mp4";
    case "mov":
      return "video/quicktime";
    default:
      return "application/octet-stream";
  }
}

export function extensionForMime(mime: string): string | null {
  const value = mime.toLowerCase().split(";")[0].trim();
  if (value === "text/plain") return "txt";
  if (value === "text/markdown") return "md";
  if (value === "text/csv") return "csv";
  if (value === "application/json") return "json";
  if (value === "application/pdf") return "pdf";
  if (value === "image/png") return "png";
  if (value === "image/jpeg") return "jpg";
  if (value === "image/webp") return "webp";
  if (value === "image/gif") return "gif";
  if (value === "audio/mpeg") return "mp3";
  if (value === "audio/mp4") return "m4a";
  if (value === "audio/wav" || value === "audio/x-wav") return "wav";
  if (value === "audio/ogg") return "ogg";
  if (value === "video/webm") return "webm";
  if (value === "video/mp4") return "mp4";
  if (value === "video/quicktime") return "mov";
  if (value === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") return "docx";
  if (value === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet") return "xlsx";
  if (value === "application/vnd.openxmlformats-officedocument.presentationml.presentation") return "pptx";
  return null;
}

export function safeExtension(value: string): string | null {
  const extension = value.trim().toLowerCase().replace(/^\./, "");
  if (EXTENSION_SET.has(extension)) return extension;
  return null;
}

export function fileExtensionFromName(name: string): string | null {
  const match = /\.([A-Za-z0-9]+)$/.exec(name.trim());
  return match ? safeExtension(match[1]) : null;
}

export function fileFilePath(fileId: string): string | null {
  if (!FILE_ID_PATTERN.test(fileId)) return null;
  const extension = fileId.slice(fileId.lastIndexOf(".") + 1).toLowerCase();
  if (!EXTENSION_SET.has(extension)) return null;
  const full = path.join(FILES_DIR, fileId);
  if (!full.startsWith(FILES_DIR + path.sep)) return null;
  return full;
}

export function fileInfo(
  fileId: string,
): { path: string; mime: string; size: number; extension: string } | null {
  const filePath = fileFilePath(fileId);
  if (!filePath) return null;
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) return null;
    const extension = fileId.slice(fileId.lastIndexOf(".") + 1).toLowerCase();
    return {
      path: filePath,
      mime: fileMimeForExtension(extension),
      size: stat.size,
      extension,
    };
  } catch {
    return null;
  }
}

function writeFile(
  prefix: "out" | "up",
  bytes: Buffer,
  extension: string,
  mime?: string,
): StoredFile {
  const normalized = safeExtension(extension);
  if (!normalized) throw new Error("unsupported_file_extension");
  ensureDir();
  const id = `${prefix}-${crypto.randomUUID()}.${normalized}`;
  const target = path.join(FILES_DIR, id);
  fs.writeFileSync(target, bytes, { mode: 0o600 });
  try {
    fs.chmodSync(target, 0o600);
  } catch {
    /* Best-effort. */
  }
  return {
    id,
    url: `/api/files/${id}`,
    mime: mime || fileMimeForExtension(normalized),
    bytes: bytes.length,
  };
}

export function saveOutputFile(
  bytes: Buffer | Uint8Array,
  extension: string,
  mime?: string,
): StoredFile {
  return writeFile("out", Buffer.from(bytes), extension, mime);
}

export function saveUploadedFile(
  bytes: Buffer | Uint8Array,
  extension: string,
  mime?: string,
): StoredFile {
  return writeFile("up", Buffer.from(bytes), extension, mime);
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

export function downloadDisposition(rawName: string): string {
  const name = sanitizeDownloadName(rawName);
  const ascii = name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}
