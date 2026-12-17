"use client";

import { Clapperboard, ImageIcon, MessageSquare } from "lucide-react";
import { clsx } from "clsx";

import type { AppMode } from "@/lib/types";

interface ModeTabsProps {
  mode: AppMode;
  onChange: (mode: AppMode) => void;
  disabled?: boolean;
}

const ITEMS: Array<{ mode: AppMode; label: string; icon: typeof ImageIcon }> = [
  { mode: "chat", label: "对话", icon: MessageSquare },
  { mode: "image", label: "生图", icon: ImageIcon },
  { mode: "video", label: "生视频", icon: Clapperboard },
];

export function ModeTabs({ mode, onChange, disabled = false }: ModeTabsProps) {
  return (
    <div className="shrink-0 border-b border-line/70 bg-canvas/70 px-2 py-1.5 sm:px-3">
      <div
        role="tablist"
        aria-label="功能分区"
        className="mx-auto flex w-full max-w-lg rounded-2xl border border-line bg-surface p-1 shadow-sm"
      >
        {ITEMS.map(({ mode: itemMode, label, icon: Icon }) => {
          const active = mode === itemMode;
          return (
            <button
              key={itemMode}
              type="button"
              role="tab"
              aria-selected={active}
              disabled={disabled && !active}
              onClick={() => onChange(itemMode)}
              className={clsx(
                "flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-xl px-2 py-2 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50",
                active
                  ? "bg-accent-soft text-accent"
                  : "text-muted hover:bg-black/[0.04] hover:text-ink dark:hover:bg-white/[0.06]",
              )}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
