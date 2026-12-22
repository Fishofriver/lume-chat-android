import type { ModelCapabilities, ProviderApiStyle, ProviderModelGroup } from "@/lib/types";

export interface SelectedModel {
  providerId: string;
  providerName: string;
  model: string;
  modelLabel: string;
  chatApiStyle?: ProviderApiStyle;
  capabilities?: ModelCapabilities;
}

export function modelSelectionValue(providerId: string, model: string): string {
  return `${encodeURIComponent(providerId)}::${encodeURIComponent(model)}`;
}

export function parseModelSelectionValue(
  value: string,
): { providerId: string; model: string } | null {
  const separator = value.indexOf("::");
  if (separator <= 0) return null;
  try {
    const providerId = decodeURIComponent(value.slice(0, separator));
    const model = decodeURIComponent(value.slice(separator + 2));
    if (!providerId || !model) return null;
    return { providerId, model };
  } catch {
    return null;
  }
}

export function findSelectedModel(
  providers: ProviderModelGroup[],
  providerId: string,
  model: string,
): SelectedModel | null {
  const provider = providers.find((group) => group.id === providerId);
  if (!provider) return null;
  const selectedModel = provider.models.find((item) => item.id === model);
  if (!selectedModel) return null;
  return {
    providerId: provider.id,
    providerName: provider.name,
    model: selectedModel.id,
    modelLabel: selectedModel.label,
    ...(selectedModel.chatApiStyle ? { chatApiStyle: selectedModel.chatApiStyle } : {}),
    ...(selectedModel.capabilities ? { capabilities: selectedModel.capabilities } : {}),
  };
}

export function firstSelection(
  providers: ProviderModelGroup[],
): { providerId: string; model: string } | null {
  for (const provider of providers) {
    const model = provider.models[0];
    if (model) return { providerId: provider.id, model: model.id };
  }
  return null;
}
