"use client";

import {
  ChevronDown,
  Menu,
  Monitor,
  Moon,
  Settings,
  Smartphone,
  Sun,
} from "lucide-react";
import { clsx } from "clsx";

import { LogoMark } from "@/components/Logo";
import { ModelSelect } from "@/components/ModelSelect";
import { useMediaQuery } from "@/lib/client/use-media-query";
import type { ProviderModelGroup, Theme } from "@/lib/types";

interface TopBarProps {
  title: string;
  providers: ProviderModelGroup[];
  providerId: string;
  model: string;
  onModelChange: (providerId: string, model: string) => void;
  modelsDisabled: boolean;
  onOpenSidebar: () => void;
  showMenu?: boolean;
  onOpenSettings: () => void;
  theme: Theme;
  onToggleTheme: () => void;
  isDesktop: boolean;
  desktopMode: boolean;
  onToggleDesktopMode: () => void;
  desktopDisabled?: boolean;
  updateAvailable?: boolean;
}

export function TopBar({
  title,
  providers,
  providerId,
  model,
  onModelChange,
  modelsDisabled,
  onOpenSidebar,
  showMenu = true,
  onOpenSettings,
  theme,
  onToggleTheme,
  isDesktop,
  desktopMode,
  onToggleDesktopMode,
  desktopDisabled = false,
  updateAvailable = false,
}: TopBarProps) {
  const systemDark = useMediaQuery("(prefers-color-scheme: dark)");
  const dark = theme === "dark" || (theme === "system" && systemDark);
  const themeLabel = dark ? "深色" : "浅色";
  const targetLabel = dark ? "浅色" : "深色";
  const themeAriaLabel =
    theme === "system"
      ? `当前跟随系统（${themeLabel}），点击切换到${targetLabel}主题`
      : `当前${themeLabel}主题，点击切换到${targetLabel}主题`;
  const showDesktopToggle = !isDesktop || desktopMode;

  return (
    <header className="flex h-14 shrink-0 items-center gap-2 border-b border-line/70 bg-canvas/85 px-2 backdrop-blur sm:px-3">
      {showMenu ? (
        <button
          type="button"
          onClick={onOpenSidebar}
          aria-label="打开会话列表"
          className="grid h-9 w-9 place-items-center rounded-xl text-muted transition hover:bg-black/5 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent lg:hidden dark:hover:bg-white/[0.07]"
        >
          <Menu className="h-[18px] w-[18px]" aria-hidden="true" />
        </button>
      ) : null}

      <div className="flex min-w-0 flex-1 items-center gap-2">
        <LogoMark size="xs" className="hidden sm:block lg:hidden" />
        <h1 className="truncate text-[13px] font-medium tracking-[-0.01em] text-ink sm:text-sm">
          {title}
        </h1>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        <div className="relative">
          <ModelSelect
            id="lume-model"
            providers={providers}
            providerId={providerId}
            model={model}
            onChange={onModelChange}
            disabled={modelsDisabled}
            placeholder={modelsDisabled ? "加载模型中…" : "未配置模型"}
            ariaLabel="选择模型"
            className="h-9 max-w-[8rem] appearance-none truncate rounded-xl border border-line bg-surface pl-3 pr-8 text-xs font-medium text-ink shadow-sm outline-none transition hover:border-accent/40 focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-60 sm:max-w-[14rem]"
          />
          <ChevronDown
            className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted"
            aria-hidden="true"
          />
        </div>

        {showDesktopToggle ? (
          <button
            type="button"
            onClick={() => {
              if (!desktopDisabled) onToggleDesktopMode();
            }}
            disabled={desktopDisabled}
            aria-pressed={desktopMode}
            aria-disabled={desktopDisabled}
            aria-label={
              desktopMode ? "退出电脑界面，回到手机界面" : "切换到电脑界面"
            }
            title={
              desktopDisabled
                ? "正在生成回复，结束后可切换界面模式"
                : desktopMode
                  ? "退出电脑版"
                  : "电脑版"
            }
            className={clsx(
              "inline-flex h-9 shrink-0 items-center justify-center rounded-xl transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-40",
              desktopMode
                ? "gap-1.5 bg-accent-soft px-2.5 text-accent"
                : "w-9 text-muted hover:bg-black/5 hover:text-ink dark:hover:bg-white/[0.07]",
            )}
          >
            {desktopMode ? (
              <Smartphone className="h-[17px] w-[17px]" aria-hidden="true" />
            ) : (
              <Monitor className="h-[17px] w-[17px]" aria-hidden="true" />
            )}
            {desktopMode ? (
              <span className="whitespace-nowrap text-[11px] font-medium">
                退出电脑版
              </span>
            ) : null}
          </button>
        ) : null}

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={themeAriaLabel}
          title={themeAriaLabel}
          className="grid h-9 w-9 place-items-center rounded-xl text-muted transition hover:bg-black/5 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:hover:bg-white/[0.07]"
        >
          {dark ? (
            <Moon className="h-[17px] w-[17px]" aria-hidden="true" />
          ) : (
            <Sun className="h-[17px] w-[17px]" aria-hidden="true" />
          )}
        </button>

        <div className="relative">
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label={updateAvailable ? "打开设置（有新版本）" : "打开设置"}
            title={updateAvailable ? "设置（发现新版本）" : "设置"}
            className="grid h-9 w-9 place-items-center rounded-xl text-muted transition hover:bg-black/5 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:hover:bg-white/[0.07]"
          >
            <Settings className="h-[17px] w-[17px]" aria-hidden="true" />
          </button>
          {updateAvailable ? (
            <span
              className="pointer-events-none absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-danger ring-2 ring-canvas"
              aria-label="有新版本可用"
            />
          ) : null}
        </div>
      </div>
    </header>
  );
}
