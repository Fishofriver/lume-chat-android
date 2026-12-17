import { NextResponse } from "next/server";

import { apiError, checkOrigin, preflightResponse } from "@/lib/server/http";
import {
  extensionForMime,
  fileMimeForExtension,
  safeExtension,
  sanitizeDownloadName,
  saveUploadedFile,
} from "@/lib/server/files";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;

export async function POST(request: Request) {
  const origin = checkOrigin(request, []);
  if (!origin.allowed) {
    return apiError(403, "origin_not_allowed", "这个来源不能访问该接口。");
  }
  const contentLength = Number(request.headers.get("content-length") || "0");
  if (Number.isFinite(contentLength) && contentLength > MAX_UPLOAD_BYTES + 1024 * 1024) {
    return apiError(413, "payload_too_large", "附件不能超过 100 MB。", origin.headers);
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return apiError(400, "invalid_upload", "无法读取上传的附件。", origin.headers);
  }
  const entry = form.get("file");
  if (!entry || typeof entry === "string") {
    return apiError(400, "missing_file", "请选择要上传的文件。", origin.headers);
  }
  if (entry.size > MAX_UPLOAD_BYTES) {
    return apiError(413, "payload_too_large", "附件不能超过 100 MB。", origin.headers);
  }
  const originalName = sanitizeDownloadName(entry.name || "附件");
  const nameExtension = /\.([A-Za-z0-9]+)$/.exec(originalName);
  const mime = (entry.type || "").toLowerCase().split(";")[0].trim();
  const extension =
    (nameExtension ? safeExtension(nameExtension[1]) : null) ||
    extensionForMime(mime);
  if (!extension) {
    return apiError(
      400,
      "unsupported_file",
      "不支持这个附件类型。支持图片、PDF、Word、Excel、PowerPoint、文本/Markdown/CSV/JSON、音频和视频常见格式。",
      origin.headers,
    );
  }
  const imageExtensions = new Set(["png", "jpg", "jpeg", "webp", "gif"]);
  const audioVideoExtensions = new Set(["mp3", "m4a", "wav", "ogg", "mp4", "webm", "mov"]);
  const typeLimit = imageExtensions.has(extension)
    ? 15 * 1024 * 1024
    : audioVideoExtensions.has(extension)
      ? 100 * 1024 * 1024
      : 50 * 1024 * 1024;
  if (entry.size > typeLimit) {
    return apiError(
      413,
      "payload_too_large",
      imageExtensions.has(extension)
        ? "图片附件不能超过 15 MB。"
        : audioVideoExtensions.has(extension)
          ? "音频/视频附件不能超过 100 MB。"
          : "文档附件不能超过 50 MB。",
      origin.headers,
    );
  }
  try {
    const bytes = Buffer.from(await entry.arrayBuffer());
    if (bytes.length === 0) {
      return apiError(400, "empty_file", "附件内容为空。", origin.headers);
    }
    if (bytes.length > typeLimit) {
      return apiError(413, "payload_too_large", "附件超过了大小限制。", origin.headers);
    }
    const stored = saveUploadedFile(
      bytes,
      extension,
      mime && mime !== "application/octet-stream" ? mime : fileMimeForExtension(extension),
    );
    const headers = new Headers(origin.headers);
    headers.set("Cache-Control", "no-store");
    return NextResponse.json(
      {
        ok: true,
        file: {
          ...stored,
          name: originalName,
        },
      },
      { headers },
    );
  } catch (error) {
    console.error(
      "[api/files/upload] failed:",
      error instanceof Error ? error.message : "unknown error",
    );
    return apiError(500, "upload_failed", "保存附件失败。", origin.headers);
  }
}

export async function OPTIONS(request: Request) {
  return preflightResponse(request, []);
}
