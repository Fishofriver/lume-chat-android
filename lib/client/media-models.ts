import { listProviderMetas } from "@/lib/client/providers";
import {
  getMediaModelSpec,
  SUPPORTED_MEDIA_PROTOCOLS,
  type MediaKind,
  type MediaModelSpec,
} from "@/lib/media-catalog";
import type { MediaModelsResponse, MediaModelOption } from "@/lib/types";

export function getMediaModelsResponse(): MediaModelsResponse {
  const providers = listProviderMetas()
    .map((provider) => {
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
      return {
        id: provider.id,
        name: provider.name,
        models: models as unknown as MediaModelOption[],
      };
    })
    .filter((provider) => provider.models.length > 0);

  const findDefault = (kind: MediaKind) => {
    for (const provider of providers) {
      const model = provider.models.find((item) => item.kind === kind);
      if (model) return { providerId: provider.id, model: model.id };
    }
    return null;
  };

  return {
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
  };
}
