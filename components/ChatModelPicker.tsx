"use client";

import { useId, useMemo, useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import { clsx } from "clsx";

import { Modal } from "@/components/Modal";
import type { SelectedModel } from "@/lib/model-selection";
import {
  effectiveReasoningEffort,
  REASONING_EFFORT_OPTIONS,
  resolveReasoningProfile,
} from "@/lib/reasoning";
import type { ProviderModelGroup, ReasoningEffort } from "@/lib/types";

function profileFor(model: SelectedModel | null) {
  return resolveReasoningProfile(model?.chatApiStyle, model?.model ?? "", model?.capabilities);
}

interface ReasoningProps {
  model: SelectedModel | null;
  effort: ReasoningEffort;
  onEffortChange: (effort: ReasoningEffort) => void;
  disabled?: boolean;
}

export function ReasoningControls({ model, effort, onEffortChange, disabled }: ReasoningProps) {
  const descriptionId = useId();
  const profile = profileFor(model);
  const current = effectiveReasoningEffort(profile, effort);
  const unavailable = REASONING_EFFORT_OPTIONS.filter(({ value }) => !profile.controls[value]);
  const description = !model
    ? "选择一个对话模型后可查看可用档位。"
    : profile.reason ??
      (unavailable.length ? `当前接口不支持「${unavailable.map(({ label }) => label).join("、")}」。` : "");
  const preferred = REASONING_EFFORT_OPTIONS.find(({ value }) => value === effort);

  return (
    <div role="group" aria-label="推理深度" aria-describedby={description ? descriptionId : undefined}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-ink">推理深度</span>
        <button
          type="button"
          aria-pressed={current === "auto"}
          disabled={disabled || effort === "auto"}
          onClick={() => onEffortChange("auto")}
          className="min-h-8 rounded-lg px-2 text-[11px] font-medium text-accent hover:bg-accent-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-65"
        >
          {effort === "auto" ? "服务商默认" : "恢复服务商默认"}
        </button>
      </div>
      <div className="grid grid-cols-4 gap-1.5">
        {REASONING_EFFORT_OPTIONS.map(({ value, label, color }) => {
          const enabled = Boolean(model && profile.controls[value]);
          return (
            <button
              type="button"
              key={value}
              disabled={disabled || !enabled}
              aria-pressed={current === value}
              title={enabled ? undefined : description}
              onClick={() => onEffortChange(value)}
              className={clsx(
                "min-h-9 rounded-lg border px-1 py-1 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed",
                enabled ? color : "bg-canvas text-muted opacity-65",
                current === value ? "border-accent ring-1 ring-accent" : "border-line",
              )}
            >
              {label}
            </button>
          );
        })}
      </div>
      {description ? (
        <p id={descriptionId} className="mt-2 break-words text-[11px] leading-4 text-muted">
          {description}
        </p>
      ) : null}
      {model && current === "auto" && preferred && !profile.reason ? (
        <p className="mt-1 text-[11px] leading-4 text-muted">
          已保留偏好「{preferred.label}」，当前请求使用服务商默认。
        </p>
      ) : null}
    </div>
  );
}

interface ChatModelPickerProps extends ReasoningProps {
  providers: ProviderModelGroup[];
  onModelChange: (providerId: string, model: string) => void;
  placeholder: string;
}

export function ChatModelPicker({
  model, effort, onEffortChange, disabled, providers, onModelChange, placeholder,
}: ChatModelPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const current = effectiveReasoningEffort(profileFor(model), effort);
  const option = REASONING_EFFORT_OPTIONS.find(({ value }) => value === current);
  const groups = useMemo(() => {
    if (!open) return [];
    const search = query.trim().toLowerCase();
    if (!search) return providers;
    return providers.map(provider => ({
      ...provider,
      models: provider.models.filter(({ id, label }) =>
        `${provider.name} ${label} ${id}`.toLowerCase().includes(search)),
    })).filter(provider => provider.models.length);
  }, [open, providers, query]);

  return (
    <>
      <button
        type="button"
        id="lume-model"
        aria-label={`选择模型与推理深度，${model?.modelLabel ?? placeholder}，${option?.label ?? "服务商默认"}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={disabled || providers.length === 0}
        onClick={() => { setQuery(""); setOpen(true); }}
        title={model?.modelLabel}
        className="flex h-9 w-full min-w-0 items-center gap-1.5 rounded-full border border-line bg-canvas px-2.5 text-left text-xs font-medium text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-60 sm:max-w-72"
      >
        <span className="min-w-0 flex-1 truncate">{model?.modelLabel ?? placeholder}</span>
        <span className={clsx("shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 text-[10px]", option?.color ?? "bg-surface-2 text-muted")}>
          {option?.label ?? "默认"}
        </span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted" aria-hidden="true" />
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="模型与推理深度" bodyClassName="flex flex-col overflow-hidden">
        {open ? (
          <div className="flex h-[min(65dvh,32rem)] min-h-0 flex-col">
            <div className="relative shrink-0 px-4 py-2.5">
              <Search className="pointer-events-none absolute left-7 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden="true" />
              <input
                type="search"
                aria-label="搜索对话模型"
                placeholder="搜索模型、原始 ID 或服务商"
                value={query}
                onChange={event => setQuery(event.target.value)}
                className="h-10 w-full rounded-xl border border-line bg-canvas pl-9 pr-3 text-sm text-ink placeholder:text-faint focus:border-accent focus:outline-none"
              />
            </div>
            <div aria-label="对话模型列表" role="region" className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-2">
              {groups.length ? groups.map(provider => (
                <section key={provider.id} className="py-1">
                  <h3 className="break-words px-2 py-1 text-[11px] font-semibold text-muted">{provider.name}</h3>
                  {provider.models.map(item => {
                    const selected = provider.id === model?.providerId && item.id === model.model;
                    return (
                      <button
                        type="button"
                        key={item.id}
                        aria-pressed={selected}
                        disabled={disabled || item.disabled}
                        onClick={() => onModelChange(provider.id, item.id)}
                        className={clsx(
                          "flex min-h-10 w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent disabled:opacity-60",
                          selected ? "bg-accent-soft text-accent" : "text-ink hover:bg-surface-2",
                        )}
                      >
                        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                          {item.label}
                          {item.label !== item.id ? <span className="block text-[11px] text-muted">{item.id}</span> : null}
                          {item.description ? <span className="block text-[11px] text-muted">{item.description}</span> : null}
                        </span>
                        {selected ? <Check className="h-4 w-4 shrink-0" aria-hidden="true" /> : null}
                      </button>
                    );
                  })}
                </section>
              )) : <p className="p-3 text-sm text-muted">没有匹配的对话模型。</p>}
            </div>
            <div className="shrink-0 border-t border-line bg-surface px-4 pb-3 pt-2">
              <ReasoningControls model={model} effort={effort} onEffortChange={onEffortChange} disabled={disabled} />
            </div>
          </div>
        ) : null}
      </Modal>
    </>
  );
}
