import { NextResponse } from "next/server";
import { z } from "zod";

import { apiError, checkOrigin, preflightResponse } from "@/lib/server/http";
import { MediaError, submitVideo } from "@/lib/server/media-service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_BODY_BYTES = 350 * 1024 * 1024;

const schema = z
  .object({
    providerId: z.string().trim().min(1).max(128),
    model: z.string().trim().min(1).max(200),
    prompt: z.string().trim().min(1).max(16000),
    aspect: z.string().trim().max(32).optional(),
    duration: z.number().int().min(1).max(60).optional(),
    resolution: z.string().trim().max(32).optional(),
    firstFrame: z.string().max(24_000_000).optional(),
    lastFrame: z.string().max(24_000_000).optional(),
    referenceImages: z.array(z.string().max(24_000_000)).max(14).optional(),
  })
  .strict();

export async function POST(request: Request) {
  const origin = checkOrigin(request, []);
  if (!origin.allowed) {
    return apiError(403, "origin_not_allowed", "这个来源不能访问该接口。");
  }
  const corsHeaders = origin.headers;
  const contentLength = Number(request.headers.get("content-length") || "0");
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return apiError(413, "payload_too_large", "参考图或请求体过大。", corsHeaders);
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError(400, "invalid_json", "请求体必须是有效的 JSON。", corsHeaders);
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return apiError(
      400,
      "invalid_request",
      parsed.error.issues[0]?.message || "视频参数不正确。",
      corsHeaders,
    );
  }
  try {
    const result = await submitVideo({ ...parsed.data, signal: request.signal });
    const headers = new Headers(corsHeaders);
    headers.set("Cache-Control", "no-store");
    return NextResponse.json({ ok: true, ...result }, { headers });
  } catch (error) {
    if (error instanceof MediaError) {
      return apiError(error.status, error.code, error.message, corsHeaders);
    }
    console.error(
      "[api/media/video] submit failed:",
      error instanceof Error ? error.message : "unknown error",
    );
    return apiError(500, "media_failed", "视频服务内部错误。", corsHeaders);
  }
}

export async function OPTIONS(request: Request) {
  return preflightResponse(request, []);
}
