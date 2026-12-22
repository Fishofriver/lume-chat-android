"use client";

import { Select, type SelectOption } from "@/components/Select";
import {
  findSelectedModel,
  modelSelectionValue,
  parseModelSelectionValue,
} from "@/lib/model-selection";
import type { ProviderModelGroup } from "@/lib/types";

interface ModelSelectProps {
  id: string;
  providers: ProviderModelGroup[];
  providerId: string;
  model: string;
  onChange: (providerId: string, model: string) => void;
  className: string;
  disabled?: boolean;
  placeholder?: string;
  ariaLabel?: string;
}

/**
 * Grouped model picker built on the shared app Select sheet. Keeps the same
 * provider/model value encoding and props as the former native select.
 */
export function ModelSelect({
  id,
  providers,
  providerId,
  model,
  onChange,
  className,
  disabled,
  placeholder = "未配置模型",
  ariaLabel = "选择模型",
}: ModelSelectProps) {
  const selected = findSelectedModel(providers, providerId, model);
  const value = selected ? modelSelectionValue(selected.providerId, selected.model) : "";

  const options: SelectOption[] = providers.length === 0
    ? [{ value: "", label: placeholder, disabled: true }]
    : [
        ...(selected
          ? []
          : [{ value: "", label: placeholder, disabled: true }]),
        ...providers.flatMap((provider) =>
          provider.models.map((item) => ({
            value: modelSelectionValue(provider.id, item.id),
            label: item.label,
            description: item.description,
            disabled: item.disabled,
            group: provider.name,
          })),
        ),
      ];

  return (
    <Select
      id={id}
      value={value}
      options={options}
      onChange={(next) => {
        const parsed = parseModelSelectionValue(next);
        if (parsed) onChange(parsed.providerId, parsed.model);
      }}
      ariaLabel={ariaLabel}
      title="选择模型"
      placeholder={placeholder}
      disabled={disabled || providers.length === 0}
      className={className}
    />
  );
}
