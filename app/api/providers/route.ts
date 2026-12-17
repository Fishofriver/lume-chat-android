import { NextResponse } from "next/server";
import { z } from "zod";

import {
  apiError,
  checkOrigin,
  preflightResponse,
} from "@/lib/server/http";
import {
  deleteProvider,
  listPublicProviders,
  ProviderValidationError,
  saveProvider,
} from "@/lib/server/providers";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_BODY_BYTES = 1_000_000;

const apiStyleSchema = z.enum(["chat", "responses", "messages"]);

const saveSchema = z
  .object({
    action: z.literal("save"),
    id: z.string().trim().min(1).max(128).optional(),
    name: z.string().trim().min(1, "请填写服务商名称").max(80, "服务商名称过长"),
    baseUrl: z.string().trim().min(1, "请填写接口地址").max(2048, "接口地址过长"),
    apiStyle: apiStyleSchema,
    apiKey: z.string().max(8192, "API Key 过长").optional(),
    clearKey: z.boolean().optional(),
    models: z
      .array(z.string().trim().min(1).max(200))
      .min(1, "请至少添加一个模型")
      .max(300, "模型数量过多"),
  })
  .strict();

const deleteSchema = z
  .object({
    action: z.literal("delete"),
    id: z.string().trim().min(1).max(128),
  })
  .strict();

const requestSchema = z.union([saveSchema, deleteSchema]);

function sameOrigin(request: Request) {
  return checkOrigin(request, []);
}

export async function GET(request: Request) {
  const origin = sameOrigin(request);
  if (!origin.allowed) {
    return apiError(403, "origin_not_allowed", "这个来源不能访问该接口。");
  }
  const headers = new Headers(origin.headers);
  headers.set("Cache-Control", "no-store");
  return NextResponse.json({ providers: listPublicProviders() }, { headers });
}

export async function POST(request: Request) {
  const origin = sameOrigin(request);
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

  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(
      400,
      "invalid_request",
      parsed.error.issues[0]?.message || "服务商配置不正确。",
      corsHeaders,
    );
  }

  try {
    if (parsed.data.action === "delete") {
      if (!deleteProvider(parsed.data.id)) {
        return apiError(404, "not_found", "服务商不存在。", corsHeaders);
      }
    } else {
      saveProvider(parsed.data);
    }
    const headers = new Headers(corsHeaders);
    headers.set("Cache-Control", "no-store");
    return NextResponse.json({ ok: true, providers: listPublicProviders() }, { headers });
  } catch (error) {
    if (error instanceof ProviderValidationError) {
      return apiError(400, "invalid_request", error.message, corsHeaders);
    }
    console.error(
      "[api/providers] save failed:",
      error instanceof Error ? error.message : "unknown error",
    );
    return apiError(500, "storage_error", "保存服务商配置失败，请检查服务端存储权限。", corsHeaders);
  }
}

export async function OPTIONS(request: Request) {
  return preflightResponse(request, []);
}
