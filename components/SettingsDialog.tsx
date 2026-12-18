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
import {
  APP_AUTHOR,
  APP_VERSION,
  DEFAULT_UPDATE_SOURCE,
  UPDATE_CHANNEL_OPTIONS,
} from "@/lib/client/app-info";
import { CLIENT_CONFIG } from "@/lib/client/config";
import {
  checkForUpdate,
  isNewerVersion,
  type UpdateInfo,
} from "@/lib/client/update";
import { findSelectedModel } from "@/lib/model-selection";
import type { ModelsResponse, Settings, Theme } from "@/lib/types";

interface SettingsDialogProps {
  open: boolean;
  onClose: () => void;
  settings: Settings;
  onChange: (patch: Partial<Settings>) => void;
  modelsInfo: ModelsResponse | null;
  loadingModels: boolean;
  initialTab?: "models" | "providers" | "about";
  onProvidersChanged: () => void | Promise<void>;
  isDesktop: boolean;
  viewportLocked?: boolean;
  updateInfo?: UpdateInfo | null;
  updateAvailable?: boolean;
  onUpdateInfo?: (info: UpdateInfo) => void;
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
  viewportLocked = false,
  updateInfo = null,
  updateAvailable = false,
  onUpdateInfo,
}: SettingsDialogProps) {
  const [tab, setTab] = useState<"models" | "providers" | "about">(initialTab);
  const [checking, setChecking] = useState(false);
  const [checkMessage, setCheckMessage] = useState("");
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
  const chatIdleTimeoutSec =
    settings.chatIdleTimeoutSec ?? CLIENT_CONFIG.chatIdleTimeoutMs / 1000;
  const imageTimeoutSec =
    settings.imageTimeoutSec ?? CLIENT_CONFIG.imageTimeoutMs / 1000;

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
        <button
          type="button"
          role="tab"
          aria-selected={tab === "about"}
          onClick={() => setTab("about")}
          className={clsx(
            "relative rounded-t-lg border-b-2 px-3 py-2 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
            tab === "about"
              ? "border-accent text-ink"
              : "border-transparent text-muted hover:text-ink",
          )}
        >
          关于与更新
          {updateAvailable ? (
            <span
              className="absolute right-1 top-1.5 h-1.5 w-1.5 rounded-full bg-danger"
              aria-label="有新版本"
            />
          ) : null}
        </button>
      </div>

      {tab === "providers" ? (
        <div className="px-5 py-5">
          <ProviderManager onProvidersChanged={onProvidersChanged} />
        </div>
      ) : tab === "about" ? (
        <div className="space-y-6 px-5 py-5">
          <section aria-labelledby="settings-about-title">
            <h3
              id="settings-about-title"
              className="mb-2 text-xs font-semibold uppercase tracking-[0.12em] text-faint"
            >
              当前版本
            </h3>
            <div className="rounded-2xl border border-line bg-canvas px-3.5 py-3 text-sm">
              <p className="font-medium text-ink">Lume Chat v{APP_VERSION}</p>
              <p className="mt-1 text-[11px] leading-5 text-muted">
                作者：{APP_AUTHOR}
              </p>
            </div>
          </section>

          <section aria-labelledby="settings-update-title">
            <h3
              id="settings-update-title"
              className="mb-2 text-xs font-semibold uppercase tracking-[0.12em] text-faint"
            >
              更新源与检查更新
            </h3>
            <div className="mb-3">
              <label
                htmlFor="settings-update-channel"
                className="mb-1 block text-[11px] font-medium text-muted"
              >
                版本渠道
              </label>
              <select
                id="settings-update-channel"
                value={settings.updateChannel ?? "stable"}
                onChange={(event) =>
                  onChange({
                    updateChannel:
                      event.target.value === "beta" ? "beta" : "stable",
                  })
                }
                className="w-full rounded-xl border border-line bg-canvas px-3 py-2.5 text-xs leading-5 text-ink outline-none transition focus:border-accent focus-visible:ring-2 focus-visible:ring-accent"
              >
                {UPDATE_CHANNEL_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}（{option.hint}）
                  </option>
                ))}
              </select>
              <p className="mt-2 text-[11px] leading-5 text-faint">
                默认 GitHub 源会按渠道筛选：正式版只看非预发布，预览版包含预发布。自定义源可返回发布列表、带 prerelease/channel 字段的 JSON、按渠道分组的 JSON 或版本号文本。
              </p>
            </div>
            <label htmlFor="settings-update-source" className="sr-only">
              更新源地址
            </label>
            <input
              id="settings-update-source"
              type="url"
              value={settings.updateSource ?? ""}
              onChange={(event) => onChange({ updateSource: event.target.value })}
              placeholder={DEFAULT_UPDATE_SOURCE}
              className="w-full rounded-xl border border-line bg-canvas px-3 py-2.5 text-xs leading-5 text-ink outline-none transition placeholder:text-faint focus:border-accent focus-visible:ring-2 focus-visible:ring-accent"
            />
            <p className="mt-2 text-[11px] leading-5 text-faint">
              支持 GitHub Release 列表/单个 Release JSON、版本信息 JSON 或纯版本号文本。留空使用默认更新源。
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={checking}
                onClick={async () => {
                  setChecking(true);
                  setCheckMessage("");
                  const result = await checkForUpdate(
                    settings.updateSource,
                    settings.updateChannel ?? "stable",
                  );
                  setChecking(false);
                  if (result.error) {
                    setCheckMessage(result.error);
                    return;
                  }
                  if (result.info) {
                    onUpdateInfo?.(result.info);
                    setCheckMessage(
                      isNewerVersion(result.info.version, APP_VERSION)
                        ? `发现新版本 v${result.info.version}`
                        : `当前已是最新版本（更新源最新为 v${result.info.version}）。`,
                    );
                  }
                }}
                className="rounded-xl bg-accent px-3 py-2 text-xs font-medium text-white transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50"
              >
                {checking ? "正在检查…" : "检查更新"}
              </button>
              {updateInfo ? (
                <span className="text-[11px] text-muted">
                  上次检查{updateInfo.channel
                    ? `（${updateInfo.channel === "beta" ? "预览版" : "正式版"}）`
                    : ""}
                  ：v{updateInfo.version}
                  {updateAvailable ? "（有更新）" : "（已是最新）"}
                </span>
              ) : null}
            </div>
            {checkMessage ? (
              <p className="mt-2 text-[11px] leading-5 text-muted" role="status">
                {checkMessage}
              </p>
            ) : null}
          </section>

          {updateInfo && updateAvailable ? (
            <section
              aria-labelledby="settings-new-version-title"
              className="rounded-2xl border border-accent/30 bg-accent-soft/60 px-3.5 py-3"
            >
              <h3
                id="settings-new-version-title"
                className="text-sm font-medium text-ink"
              >
                发现新版本 v{updateInfo.version}
              </h3>
              {updateInfo.notes ? (
                <p className="mt-2 max-h-40 overflow-y-auto whitespace-pre-wrap break-words text-[11px] leading-5 text-muted">
                  {updateInfo.notes}
                </p>
              ) : null}
              {updateInfo.url ? (
                <a
                  href={updateInfo.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-3 inline-flex rounded-xl bg-accent px-3 py-2 text-xs font-medium text-white transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  前往下载
                </a>
              ) : null}
            </section>
          ) : null}

          <div className="rounded-2xl bg-canvas px-3.5 py-3 text-[11px] leading-5 text-muted">
            <p>
              应用不会静默下载或自动安装更新。检查到新版本后，请手动打开下载链接，下载新的
              APK 并安装；覆盖安装通常不会清除本机会话和服务商配置。
            </p>
          </div>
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

          <section aria-labelledby="settings-timeout-title">
            <h3
              id="settings-timeout-title"
              className="mb-3 text-xs font-semibold uppercase tracking-[0.12em] text-faint"
            >
              响应超时
            </h3>
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <label
                  htmlFor="settings-chat-idle-timeout"
                  className="text-sm font-medium text-ink"
                >
                  对话等待（秒）
                </label>
                <input
                  id="settings-chat-idle-timeout"
                  type="number"
                  min={15}
                  max={600}
                  step={5}
                  value={Math.round(chatIdleTimeoutSec)}
                  onChange={(event) => {
                    const next = Number(event.target.value);
                    onChange({
                      chatIdleTimeoutSec: Number.isFinite(next)
                        ? Math.min(600, Math.max(15, Math.round(next)))
                        : undefined,
                    });
                  }}
                  className="w-24 rounded-xl border border-line bg-canvas px-3 py-2 text-right text-sm text-ink outline-none transition focus:border-accent focus-visible:ring-2 focus-visible:ring-accent"
                />
              </div>
              <div className="flex items-center justify-between gap-3">
                <label
                  htmlFor="settings-image-timeout"
                  className="text-sm font-medium text-ink"
                >
                  生图等待（秒）
                </label>
                <input
                  id="settings-image-timeout"
                  type="number"
                  min={30}
                  max={1800}
                  step={30}
                  value={Math.round(imageTimeoutSec)}
                  onChange={(event) => {
                    const next = Number(event.target.value);
                    onChange({
                      imageTimeoutSec: Number.isFinite(next)
                        ? Math.min(1800, Math.max(30, Math.round(next)))
                        : undefined,
                    });
                  }}
                  className="w-24 rounded-xl border border-line bg-canvas px-3 py-2 text-right text-sm text-ink outline-none transition focus:border-accent focus-visible:ring-2 focus-visible:ring-accent"
                />
              </div>
            </div>
            <p className="mt-2 text-[11px] leading-5 text-faint">
              对话超时按“连续没有收到任何数据”计算，思考过程也算活动；生图等待覆盖一次图片请求的最长时间。
            </p>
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
                  disabled={viewportLocked}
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
                  disabled={viewportLocked}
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
                {viewportLocked
                  ? " 正在生成回复或处理媒体，暂时不能切换界面模式。"
                  : " 切换后应用会重新载入界面。"}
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
