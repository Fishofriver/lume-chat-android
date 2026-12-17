"use client";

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
 * A native select grouped by provider. The native control keeps keyboard
 * navigation and screen-reader semantics; optgroups make the provider split
 * explicit.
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
  ariaLabel,
}: ModelSelectProps) {
  const selected = findSelectedModel(providers, providerId, model);
  const value = selected ? modelSelectionValue(selected.providerId, selected.model) : "";

  return (
    <select
      id={id}
      aria-label={ariaLabel}
      value={value}
      disabled={disabled || providers.length === 0}
      onChange={(event) => {
        const next = parseModelSelectionValue(event.target.value);
        if (next) onChange(next.providerId, next.model);
      }}
      className={className}
    >
      {providers.length === 0 ? (
        <option value="">{placeholder}</option>
      ) : (
        <>
          {!selected && (
            <option value="" disabled>
              选择模型
            </option>
          )}
          {providers.map((provider) => (
            <optgroup key={provider.id} label={provider.name}>
              {provider.models.map((item) => (
                <option
                  key={`${provider.id}:${item.id}`}
                  value={modelSelectionValue(provider.id, item.id)}
                >
                  {item.label}
                </option>
              ))}
            </optgroup>
          ))}
        </>
      )}
    </select>
  );
}
