import { NextResponse } from "next/server";

import { isChatModel } from "@/lib/media-catalog";
import { serverConfig } from "@/lib/server/config";
import {
  apiError,
  checkOrigin,
  preflightResponse,
} from "@/lib/server/http";
import { defaultSelection, listPublicProviders } from "@/lib/server/providers";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  const origin = checkOrigin(request, serverConfig.allowedOrigins);
  if (!origin.allowed) {
    return apiError(403, "origin_not_allowed", "这个来源不能访问该接口。");
  }

  const headers = new Headers(origin.headers);
  headers.set("Cache-Control", "no-store");

  const providers = listPublicProviders()
    .map((provider) => ({
      id: provider.id,
      name: provider.name,
      models: provider.models
        .filter((model) => isChatModel(model.id))
        .map((model) => ({
          id: model.id,
          label: model.label,
        })),
    }))
    .filter((provider) => provider.models.length > 0);

  return NextResponse.json(
    {
      providers,
      defaultSelection: defaultSelection(),
      configured: providers.some((provider) => provider.models.length > 0),
      // Only public, non-secret defaults are exposed. Never return a key or
      // the raw base URL through this model-list endpoint.
      defaults: {
        temperature: serverConfig.defaultTemperature,
        maxTokens: serverConfig.maxOutputTokens,
      },
      limits: {
        maxMessages: serverConfig.maxMessages,
        maxMessageChars: serverConfig.maxMessageChars,
        maxTotalChars: serverConfig.maxTotalChars,
        maxSystemPromptChars: serverConfig.maxSystemPromptChars,
      },
    },
    { headers },
  );
}

export async function OPTIONS(request: Request) {
  return preflightResponse(request, serverConfig.allowedOrigins);
}
