import { NextResponse } from "next/server";
import { z } from "zod";

import { apiError, checkOrigin, preflightResponse } from "@/lib/server/http";
import { createExportArtifact, type ExportInput } from "@/lib/server/export";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_BODY_BYTES = 3 * 1024 * 1024;

const sheetSchema = z.object({
  name: z.string().max(80).optional(),
  rows: z
    .array(z.array(z.union([z.string().max(10000), z.number(), z.boolean(), z.null()])))
    .max(10000),
});

const slideSchema = z.object({
  title: z.string().max(300).optional(),
  bullets: z.array(z.string().max(5000)).max(100).optional(),
  content: z.string().max(50000).optional(),
});

const schema = z
  .object({
    format: z.enum(["txt", "md", "docx", "xlsx", "pptx"]),
    title: z.string().max(200).optional(),
    fileName: z.string().max(200).optional(),
    content: z.string().max(2_000_000).optional(),
    sheets: z.array(sheetSchema).max(30).optional(),
    slides: z.array(slideSchema).max(100).optional(),
  })
  .strict();

export async function POST(request: Request) {
  const origin = checkOrigin(request, []);
  if (!origin.allowed) {
    return apiError(403, "origin_not_allowed", "这个来源不能访问该接口。");
  }
  const contentLength = Number(request.headers.get("content-length") || "0");
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return apiError(413, "payload_too_large", "要导出的内容过长。", origin.headers);
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError(400, "invalid_json", "请求体必须是有效的 JSON。", origin.headers);
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return apiError(
      400,
      "invalid_request",
      parsed.error.issues[0]?.message || "导出参数不正确。",
      origin.headers,
    );
  }
  const input = parsed.data as ExportInput;
  if (!input.content && !input.sheets && !input.slides) {
    return apiError(400, "empty_content", "没有可导出的内容。", origin.headers);
  }
  try {
    const file = await createExportArtifact(input);
    const headers = new Headers(origin.headers);
    headers.set("Cache-Control", "no-store");
    return NextResponse.json({ ok: true, file }, { headers });
  } catch (error) {
    console.error(
      "[api/files/export] failed:",
      error instanceof Error ? error.message : "unknown error",
    );
    return apiError(500, "export_failed", "生成文件失败。", origin.headers);
  }
}

export async function OPTIONS(request: Request) {
  return preflightResponse(request, []);
}
