import { NextResponse } from "next/server";

import { serverConfig } from "@/lib/server/config";
import {
  getMediaModelSpec,
  SUPPORTED_MEDIA_PROTOCOLS,
  type MediaKind,
  type MediaModelSpec,
} from "@/lib/media-catalog";
import { apiError, checkOrigin, preflightResponse } from "@/lib/server/http";
import { listPublicProviders } from "@/lib/server/providers";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  const origin = checkOrigin(request, []);
  if (!origin.allowed) {
    return apiError(403, "origin_not_allowed", "这个来源不能访问该接口。");
  }
  const providers = listPublicProviders().map((provider) => {
    const models = provider.models
      .map((model) => {
        const spec = getMediaModelSpec(provider.baseUrl, model.id);
        if (!spec || !spec.protocol) return null;
        if (!SUPPORTED_MEDIA_PROTOCOLS.includes(spec.protocol)) return null;
        return {
          ...spec,
          label: model.label || spec.label,
        } satisfies MediaModelSpec;
      })
      .filter((model): model is MediaModelSpec => Boolean(model));
    return { id: provider.id, name: provider.name, models };
  }).filter((provider) => provider.models.length > 0);

  const findDefault = (kind: MediaKind) => {
    for (const provider of providers) {
      const model = provider.models.find((item) => item.kind === kind);
      if (model) return { providerId: provider.id, model: model.id };
    }
    return null;
  };

  const headers = new Headers(origin.headers);
  headers.set("Cache-Control", "no-store");
  return NextResponse.json(
    {
      providers,
      defaultImage: findDefault("image"),
      defaultVideo: findDefault("video"),
      defaults: {
        imageCount: 1,
        videoDuration: 5,
      },
      limits: {
        promptBytes: 4096,
        maxImageBytes: 30 * 1024 * 1024,
        maxVideoBytes: 250 * 1024 * 1024,
      },
    },
    { headers },
  );
}

export async function OPTIONS(request: Request) {
  return preflightResponse(request, []);
}
