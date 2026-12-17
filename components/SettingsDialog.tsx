"use client";

import { useEffect, useState } from "react";
import {
  ChevronDown,
  Monitor,
  Moon,
  Smartphone,
  Sun,
  SunMoon,
} from "lucide-react";
import { clsx } from "clsx";

import { Modal } from "@/components/Modal";
import { ModelSelect } from "@/components/ModelSelect";
import { ProviderManager } from "@/components/ProviderManager";
import { findSelectedModel } from "@/lib/model-selection";
import type { ModelsResponse, Settings, Theme } from "@/lib/types";

interface SettingsDialogProps {
  open: boolean;
  onClose: () => void;
  settings: Settings;
  onChange: (patch: Partial<Settings>) => void;
  modelsInfo: ModelsResponse | null;
  loadingModels: boolean;
  initialTab?: "models" | "providers";
  onProvidersChanged: () => void | Promise<void>;
  isDesktop: boolean;
}

const THEME_OPTIONS: Array<{
  value: Theme;
  label: string;
  icon: typeof Sun;
}> = [
  { value: "system", label: "跟随系统", icon: SunMoon },
  { value: "light", label: "浅色", icon: Sun },
  { value: "dark", label: "深色", icon: Moon },
];

export function SettingsDialog({
  open,
  onClose,
  settings,
  onChange,
  modelsInfo,
  loadingModels,
  initialTab = "models",
  onProvidersChanged,
  isDesktop,
}: SettingsDialogProps) {
  const [tab, setTab] = useState<"models" | "providers">(initialTab);
  const providers = modelsInfo?.providers ?? [];
  const configured = modelsInfo?.configured ?? false;
  const defaultTemperature = modelsInfo?.defaults.temperature ?? 0.7;
  const temperature = settings.temperature ?? defaultTemperature;
  const maxTokens = modelsInfo?.defaults.maxTokens;
  const maxPromptChars = modelsInfo?.limits.maxSystemPromptChars ?? 4000;
  const selected = findSelectedModel(
    providers,
    settings.providerId,
    settings.model,
  );

  useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);

  return (
    <Modal open={open} onClose={onClose} title="设置">
      <div
        role="tablist"
        aria-label="设置分类"
        className="sticky top-0 z-10 flex gap-1 border-b border-line/70 bg-surface px-5 pt-3"
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === "models"}
          onClick={() => setTab("models")}
          className={clsx(
            "rounded-t-lg border-b-2 px-3 py-2 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
            tab === "models"
              ? "border-accent text-ink"
              : "border-transparent text-muted hover:text-ink",
          )}
        >
          模型与对话
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "providers"}
          onClick={() => setTab("providers")}
          className={clsx(
            "rounded-t-lg border-b-2 px-3 py-2 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
            tab === "providers"
              ? "border-accent text-ink"
              : "border-transparent text-muted hover:text-ink",
          )}
        >
          服务商
        </button>
      </div>

      {tab === "providers" ? (
        <div className="px-5 py-5">
          <ProviderManager onProvidersChanged={onProvidersChanged} />
        </div>
      ) : (
        <div className="space-y-6 px-5 py-5">
          {!configured && !loadingModels && (
            <div className="rounded-2xl border border-amber-500/25 bg-amber-500/[0.07] px-3.5 py-3 text-xs leading-5 text-amber-700 dark:text-amber-300">
              <p>还没有添加服务商。先到「服务商」页添加 GPT、Grok、Claude 或其他兼容接口。</p>
              <button
                type="button"
                onClick={() => setTab("providers")}
                className="mt-2 rounded-lg bg-amber-500/10 px-2.5 py-1 font-medium transition hover:bg-amber-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
              >
                去添加服务商
              </button>
            </div>
          )}

          <section aria-labelledby="settings-model-title">
            <div className="mb-2 flex items-center justify-between">
              <h3
                id="settings-model-title"
                className="text-xs font-semibold uppercase tracking-[0.12em] text-faint"
              >
                模型
              </h3>
              {providers.length > 0 ? (
                <span className="text-[11px] text-faint">
                  已添加 {providers.length} 个服务商
                </span>
              ) : null}
            </div>
            <div className="relative">
              <ModelSelect
                id="settings-model"
                providers={providers}
                providerId={settings.providerId}
                model={settings.model}
                onChange={(providerId, model) => onChange({ providerId, model })}
                disabled={loadingModels}
                placeholder={loadingModels ? "正在读取模型…" : "尚未添加服务商"}
                ariaLabel="选择模型"
                className="h-10 w-full appearance-none rounded-xl border border-line bg-canvas px-3 pr-9 text-sm text-ink outline-none transition focus:border-accent focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-60"
              />
              <ChevronDown
                className="pointer-events-none absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted"
                aria-hidden="true"
              />
            </div>
            {selected ? (
              <p className="mt-2 text-[11px] leading-5 text-muted">
                当前：{selected.providerName} / {selected.modelLabel}
              </p>
            ) : null}
            <p className="mt-2 text-[11px] leading-5 text-faint">
              模型按服务商分组显示。服务商地址、API Key 和模型在「服务商」页管理。
            </p>
          </section>

          <section aria-labelledby="settings-generation-title">
            <h3
              id="settings-generation-title"
              className="mb-3 text-xs font-semibold uppercase tracking-[0.12em] text-faint"
            >
              生成参数
            </h3>
            <div className="flex items-center justify-between gap-3">
              <label htmlFor="settings-temperature" className="text-sm font-medium text-ink">
                温度
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onChange({ temperature: undefined })}
                  className="rounded-lg px-2 py-1 text-[11px] text-muted transition hover:bg-black/5 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:hover:bg-white/10"
                >
                  用默认值
                </button>
                <span className="w-9 text-right font-mono text-xs text-muted">
                  {temperature.toFixed(1)}
                </span>
              </div>
            </div>
            <input
              id="settings-temperature"
              type="range"
              min={0}
              max={2}
              step={0.1}
              value={temperature}
              onChange={(event) => onChange({ temperature: Number(event.target.value) })}
              aria-label="模型温度"
              aria-valuetext={`${temperature.toFixed(1)}，默认 ${defaultTemperature.toFixed(1)}`}
              className="mt-2 h-2 w-full cursor-pointer accent-accent"
            />
            <div className="mt-1 flex justify-between text-[11px] text-faint">
              <span>更稳定</span>
              <span>更多变化</span>
            </div>
            {maxTokens ? (
              <p className="mt-3 text-[11px] leading-5 text-muted">
                单次回复上限：{maxTokens.toLocaleString()} tokens（内置默认）
              </p>
            ) : null}
          </section>

          <section aria-labelledby="settings-prompt-title">
            <div className="mb-2 flex items-center justify-between">
              <h3
                id="settings-prompt-title"
                className="text-xs font-semibold uppercase tracking-[0.12em] text-faint"
              >
                系统提示词
              </h3>
              {maxPromptChars > 0 ? (
                <span className="text-[11px] text-faint">
                  {settings.systemPrompt.length} / {maxPromptChars}
                </span>
              ) : null}
            </div>
            <label htmlFor="settings-system-prompt" className="sr-only">
              系统提示词
            </label>
            <textarea
              id="settings-system-prompt"
              value={settings.systemPrompt}
              onChange={(event) => onChange({ systemPrompt: event.target.value })}
              rows={4}
              maxLength={maxPromptChars > 0 ? maxPromptChars : undefined}
              placeholder="留空则使用内置默认提示词"
              className="w-full resize-y rounded-xl border border-line bg-canvas px-3 py-2.5 text-sm leading-6 text-ink outline-none transition placeholder:text-faint focus:border-accent focus-visible:ring-2 focus-visible:ring-accent"
            />
            <p className="mt-2 text-[11px] leading-5 text-faint">
              只影响之后发送的消息；当前对话的旧回复不会被改写。
            </p>
          </section>

          <section aria-labelledby="settings-theme-title">
            <h3
              id="settings-theme-title"
              className="mb-2 text-xs font-semibold uppercase tracking-[0.12em] text-faint"
            >
              主题
            </h3>
            <div className="grid grid-cols-3 gap-2">
              {THEME_OPTIONS.map(({ value, label, icon: Icon }) => {
                const active = settings.theme === value;
                return (
                  <button
                    key={value}
                    type="button"
                    onClick={() => onChange({ theme: value })}
                    aria-pressed={active}
                    className={clsx(
                      "flex items-center justify-center gap-1.5 rounded-xl border px-2 py-2 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                      active
                        ? "border-accent/50 bg-accent-soft text-accent"
                        : "border-line text-muted hover:bg-black/[0.04] hover:text-ink dark:hover:bg-white/[0.06]",
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    {label}
                  </button>
                );
              })}
            </div>
          </section>

          {(!isDesktop || settings.desktopMode) && (
            <section aria-labelledby="settings-view-title">
              <h3
                id="settings-view-title"
                className="mb-2 text-xs font-semibold uppercase tracking-[0.12em] text-faint"
              >
                界面模式
              </h3>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onChange({ desktopMode: false })}
                  aria-pressed={!settings.desktopMode}
                  className={clsx(
                    "flex items-center justify-center gap-1.5 rounded-xl border px-2 py-2 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                    !settings.desktopMode
                      ? "border-accent/50 bg-accent-soft text-accent"
                      : "border-line text-muted hover:bg-black/[0.04] hover:text-ink dark:hover:bg-white/[0.06]",
                  )}
                >
                  <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
                  手机界面
                </button>
                <button
                  type="button"
                  onClick={() => onChange({ desktopMode: true })}
                  aria-pressed={settings.desktopMode}
                  className={clsx(
                    "flex items-center justify-center gap-1.5 rounded-xl border px-2 py-2 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                    settings.desktopMode
                      ? "border-accent/50 bg-accent-soft text-accent"
                      : "border-line text-muted hover:bg-black/[0.04] hover:text-ink dark:hover:bg-white/[0.06]",
                  )}
                >
                  <Monitor className="h-3.5 w-3.5" aria-hidden="true" />
                  电脑界面
                </button>
              </div>
              <p className="mt-2 text-[11px] leading-5 text-faint">
                电脑界面按桌面宽度布局，并整体缩小以适配当前屏幕；可以双指放大查看。
              </p>
            </section>
          )}

          <div className="rounded-2xl bg-canvas px-3.5 py-3 text-[11px] leading-5 text-muted">
            <p>
              <span className="font-medium text-ink">隐私说明：</span>{" "}
              API Key 加密保存在本机安全存储（Android Keystore）中，页面不会收到已保存的
              Key。会话内容保存在本机应用的本地存储中，不会上传到额外的云端服务。
            </p>
          </div>
        </div>
      )}

      <div className="flex justify-end border-t border-line/70 px-5 py-3">
        <button
          type="button"
          onClick={onClose}
          className="rounded-xl bg-accent px-4 py-2 text-sm font-medium text-white transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
        >
          完成
        </button>
      </div>
    </Modal>
  );
}
