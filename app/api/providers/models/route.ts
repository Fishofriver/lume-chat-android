import { NextResponse } from "next/server";
import { z } from "zod";

import {
  apiError,
  checkOrigin,
  preflightResponse,
} from "@/lib/server/http";
import { fetchProviderModels } from "@/lib/server/providers";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_BODY_BYTES = 100_000;

const schema = z
  .object({
    id: z.string().trim().min(1).max(128).optional(),
    baseUrl: z.string().trim().max(2048).optional(),
    apiStyle: z.enum(["chat", "responses", "messages"]).optional(),
    apiKey: z.string().max(8192).optional(),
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
    return apiError(413, "payload_too_large", "请求体过大。", corsHeaders);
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
      parsed.error.issues[0]?.message || "服务商配置不正确。",
      corsHeaders,
    );
  }

  if (!parsed.data.id && !parsed.data.baseUrl) {
    return apiError(400, "invalid_request", "请先填写接口地址。", corsHeaders);
  }

  const result = await fetchProviderModels(parsed.data);
  if (!result.ok || !result.models) {
    return apiError(
      502,
      "provider_models_failed",
      result.message || "无法读取模型列表。",
      corsHeaders,
    );
  }

  const headers = new Headers(corsHeaders);
  headers.set("Cache-Control", "no-store");
  return NextResponse.json(
    { models: result.models, ...(result.notice ? { notice: result.notice } : {}) },
    { headers },
  );
}

export async function OPTIONS(request: Request) {
  return preflightResponse(request, []);
}
