import "server-only";

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const DATA_DIR = process.env.LUME_DATA_DIR
  ? path.resolve(process.env.LUME_DATA_DIR)
  : path.join(process.cwd(), "data");
const MEDIA_DIR = path.join(DATA_DIR, "media");

const FILE_ID_PATTERN =
  /^(img|vid)-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|jpeg|webp|gif|mp4|webm)$/i;

export interface StoredMedia {
  id: string;
  url: string;
  mime: string;
  bytes: number;
}

function ensureDir(): void {
  fs.mkdirSync(MEDIA_DIR, { recursive: true, mode: 0o700 });
  try {
    fs.chmodSync(MEDIA_DIR, 0o700);
  } catch {
    /* Best-effort on filesystems without POSIX modes. */
  }
}

function extensionForMime(mime: string, kind: "image" | "video"): string {
  const value = mime.toLowerCase().split(";")[0].trim();
  if (value === "image/png") return "png";
  if (value === "image/jpeg" || value === "image/jpg") return "jpg";
  if (value === "image/webp") return "webp";
  if (value === "image/gif") return "gif";
  if (value === "video/mp4") return "mp4";
  if (value === "video/webm") return "webm";
  return kind === "image" ? "png" : "mp4";
}

function mimeForExtension(extension: string): string {
  switch (extension.toLowerCase()) {
    case "png":
      return "image/png";
    case "jpg":
    case "jpeg":
      return "image/jpeg";
    case "webp":
      return "image/webp";
    case "gif":
      return "image/gif";
    case "mp4":
      return "video/mp4";
    case "webm":
      return "video/webm";
    default:
      return "application/octet-stream";
  }
}

function sniffImageExtension(bytes: Buffer): string | null {
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return "png";
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "jpg";
  }
  if (
    bytes.length >= 12 &&
    bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
    bytes.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "webp";
  }
  if (bytes.length >= 6 && bytes.subarray(0, 6).toString("ascii") === "GIF87a") return "gif";
  if (bytes.length >= 6 && bytes.subarray(0, 6).toString("ascii") === "GIF89a") return "gif";
  return null;
}

export function mediaFilePath(fileId: string): string | null {
  if (!FILE_ID_PATTERN.test(fileId)) return null;
  const full = path.join(MEDIA_DIR, fileId);
  if (!full.startsWith(MEDIA_DIR + path.sep)) return null;
  return full;
}

export function mediaFileInfo(
  fileId: string,
): { path: string; mime: string; size: number } | null {
  const filePath = mediaFilePath(fileId);
  if (!filePath) return null;
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) return null;
    const extension = path.extname(fileId).slice(1);
    return { path: filePath, mime: mimeForExtension(extension), size: stat.size };
  } catch {
    return null;
  }
}

function writeMediaFile(
  kind: "image" | "video",
  bytes: Buffer,
  mime: string,
  extensionOverride?: string,
): StoredMedia {
  ensureDir();
  const extension =
    extensionOverride ?? extensionForMime(mime, kind);
  const id = `${kind === "image" ? "img" : "vid"}-${crypto.randomUUID()}.${extension}`;
  const target = path.join(MEDIA_DIR, id);
  fs.writeFileSync(target, bytes, { mode: 0o600 });
  try {
    fs.chmodSync(target, 0o600);
  } catch {
    /* Best-effort. */
  }
  return {
    id,
    url: `/api/media/file/${id}`,
    mime: mimeForExtension(extension),
    bytes: bytes.length,
  };
}

export function saveImageBytes(bytes: Buffer, mime = ""): StoredMedia {
  const sniffed = sniffImageExtension(bytes);
  const extension = sniffed ?? extensionForMime(mime, "image");
  return writeMediaFile("image", bytes, mime || mimeForExtension(extension), extension);
}

export function saveImageBase64(encoded: string): StoredMedia {
  let value = encoded.trim();
  if (value.startsWith("data:")) {
    const comma = value.indexOf(",");
    value = comma === -1 ? "" : value.slice(comma + 1);
  }
  const bytes = Buffer.from(value, "base64");
  if (bytes.length === 0) throw new Error("empty_image");
  return saveImageBytes(bytes);
}

export async function downloadImageToStore(
  url: string,
  options: { maxBytes?: number; timeoutMs?: number } = {},
): Promise<StoredMedia> {
  const maxBytes = options.maxBytes ?? 30 * 1024 * 1024;
  const response = await fetch(url, {
    method: "GET",
    headers: { Accept: "image/*" },
    cache: "no-store",
    signal: AbortSignal.timeout(options.timeoutMs ?? 120_000),
  });
  if (!response.ok) throw new Error(`image_download_http_${response.status}`);
  const declared = Number(response.headers.get("content-length") || "0");
  if (declared > maxBytes) throw new Error("image_too_large");
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > maxBytes) throw new Error("image_too_large");
  return saveImageBytes(bytes, response.headers.get("content-type") || "");
}

export async function streamVideoToStore(
  url: string,
  options: { maxBytes?: number; timeoutMs?: number } = {},
): Promise<StoredMedia> {
  const maxBytes = options.maxBytes ?? 250 * 1024 * 1024;
  const response = await fetch(url, {
    method: "GET",
    headers: { Accept: "video/*" },
    cache: "no-store",
    signal: AbortSignal.timeout(options.timeoutMs ?? 360_000),
  });
  if (!response.ok || !response.body) {
    throw new Error(`video_download_http_${response.status}`);
  }
  const declared = Number(response.headers.get("content-length") || "0");
  if (declared > maxBytes) throw new Error("video_too_large");

  ensureDir();
  const id = `vid-${crypto.randomUUID()}.mp4`;
  const target = path.join(MEDIA_DIR, id);
  const tmp = `${target}.tmp`;
  const handle = await fs.promises.open(tmp, "w", 0o600);
  let total = 0;
  try {
    for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
      total += chunk.length;
      if (total > maxBytes) {
        await handle.close();
        fs.rmSync(tmp, { force: true });
        throw new Error("video_too_large");
      }
      await handle.write(chunk);
    }
  } finally {
    await handle.close().catch(() => undefined);
  }
  fs.renameSync(tmp, target);
  try {
    fs.chmodSync(target, 0o600);
  } catch {
    /* Best-effort. */
  }
  return {
    id,
    url: `/api/media/file/${id}`,
    mime: "video/mp4",
    bytes: total,
  };
}
