import { NextResponse } from "next/server";
import { z } from "zod";

import { apiError, checkOrigin, preflightResponse } from "@/lib/server/http";
import { getVideoStatus, MediaError } from "@/lib/server/media-service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const schema = z
  .object({
    providerId: z.string().trim().min(1).max(128),
    model: z.string().trim().min(1).max(200),
    requestId: z.string().trim().min(1).max(300),
  })
  .strict();

export async function POST(request: Request) {
  const origin = checkOrigin(request, []);
  if (!origin.allowed) {
    return apiError(403, "origin_not_allowed", "这个来源不能访问该接口。");
  }
  const corsHeaders = origin.headers;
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
      parsed.error.issues[0]?.message || "视频任务参数不正确。",
      corsHeaders,
    );
  }
  try {
    const result = await getVideoStatus({ ...parsed.data, signal: request.signal });
    const headers = new Headers(corsHeaders);
    headers.set("Cache-Control", "no-store");
    return NextResponse.json({ ok: true, ...result }, { headers });
  } catch (error) {
    if (error instanceof MediaError) {
      return apiError(error.status, error.code, error.message, corsHeaders);
    }
    console.error(
      "[api/media/video] status failed:",
      error instanceof Error ? error.message : "unknown error",
    );
    return apiError(500, "media_failed", "视频状态查询失败。", corsHeaders);
  }
}

export async function OPTIONS(request: Request) {
  return preflightResponse(request, []);
}
