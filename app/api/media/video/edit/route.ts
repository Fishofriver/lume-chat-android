import { NextResponse } from "next/server";
import { z } from "zod";

import { apiError, checkOrigin, preflightResponse } from "@/lib/server/http";
import { MediaError, submitVideoEdit } from "@/lib/server/media-service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const schema = z
  .object({
    providerId: z.string().trim().min(1).max(128),
    model: z.string().trim().min(1).max(200),
    prompt: z.string().trim().min(1).max(16000),
    sourceFileId: z.string().trim().min(1).max(200),
  })
  .strict();

export async function POST(request: Request) {
  const origin = checkOrigin(request, []);
  if (!origin.allowed) {
    return apiError(403, "origin_not_allowed", "这个来源不能访问该接口。");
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
      parsed.error.issues[0]?.message || "视频编辑参数不正确。",
      origin.headers,
    );
  }
  try {
    const result = await submitVideoEdit({ ...parsed.data, signal: request.signal });
    const headers = new Headers(origin.headers);
    headers.set("Cache-Control", "no-store");
    return NextResponse.json({ ok: true, ...result }, { headers });
  } catch (error) {
    if (error instanceof MediaError) {
      return apiError(error.status, error.code, error.message, origin.headers);
    }
    console.error(
      "[api/media/video/edit] failed:",
      error instanceof Error ? error.message : "unknown error",
    );
    return apiError(500, "media_failed", "视频编辑服务内部错误。", origin.headers);
  }
}

export async function OPTIONS(request: Request) {
  return preflightResponse(request, []);
}
