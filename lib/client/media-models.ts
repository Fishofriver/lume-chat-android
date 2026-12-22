import { listProviderMetas } from "@/lib/client/providers";
import { identifyModel, resolveMediaRoute } from "@/lib/client/model-routing";
import type { MediaKind } from "@/lib/media-catalog";
import type { MediaModelsResponse, MediaModelOption, ProviderModelGroup } from "@/lib/types";

export function getMediaModelsResponse(): MediaModelsResponse {
  const pending: NonNullable<MediaModelsResponse["pending"]> = [];
  const providers = listProviderMetas().map(provider => {
    const models: MediaModelOption[] = [];
    for (const model of provider.models) {
      const { uses, source } = identifyModel(provider.baseUrl, model);
      for (const kind of uses) {
        if (kind !== "image" && kind !== "video") continue;
        const { spec, reason } = resolveMediaRoute(provider.baseUrl, model, kind);
        if (spec) models.push({
          ...spec, description: [model.description, source, spec.protocol].filter(Boolean).join(" · "),
        });
        else pending.push({ providerId: provider.id, name: provider.name, model, kind, reason: reason ?? "待配置" });
      }
    }
    return { id: provider.id, name: provider.name, models };
  }).filter(group => group.models.length > 0);

  const findDefault = (kind: MediaKind) => {
    for (const provider of providers) {
      const model = provider.models.find((item) => item.kind === kind);
      if (model) return { providerId: provider.id, model: model.id };
    }
    return null;
  };

  return {
    providers,
    pending,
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

/** Pending entries remain visible but are never selected as defaults. */
export function mediaGroups(models: MediaModelsResponse, kind: MediaKind): ProviderModelGroup[] {
  const groups = new Map<string, ProviderModelGroup>();
  for (const provider of models.providers) {
    const options = provider.models.filter(m => m.kind === kind);
    if (options.length) groups.set(provider.id, { ...provider, models: options });
  }
  for (const entry of models.pending ?? []) {
    if (entry.kind !== kind) continue;
    const group = groups.get(entry.providerId) ?? { id: entry.providerId, name: entry.name, models: [] };
    group.models.push({ ...entry.model, disabled: true, description: entry.reason });
    groups.set(entry.providerId, group);
  }
  return Array.from(groups.values());
}
