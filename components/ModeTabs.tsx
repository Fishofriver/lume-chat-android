"use client";

import { useEffect, useRef, type RefObject } from "react";
import { Clapperboard, ImageIcon, MessageSquare } from "lucide-react";
import { clsx } from "clsx";

import type { AppMode } from "@/lib/types";

interface ModeTabsProps {
  mode: AppMode;
  onChange: (mode: AppMode) => void;
  disabled?: boolean;
  indicatorRef?: RefObject<HTMLDivElement | null>;
}

const ITEMS: Array<{ mode: AppMode; label: string; icon: typeof ImageIcon }> = [
  { mode: "chat", label: "对话", icon: MessageSquare },
  { mode: "image", label: "生图", icon: ImageIcon },
  { mode: "video", label: "生视频", icon: Clapperboard },
];

export function ModeTabs({
  mode,
  onChange,
  disabled = false,
  indicatorRef,
}: ModeTabsProps) {
  const localIndicatorRef = useRef<HTMLDivElement>(null);
  const activeIndicatorRef = indicatorRef ?? localIndicatorRef;
  const activeIndex = Math.max(
    0,
    ITEMS.findIndex((item) => item.mode === mode),
  );

  useEffect(() => {
    const indicator = activeIndicatorRef.current;
    if (!indicator) return;
    // Clear any inline transition left by a swipe drag so this move uses the
    // CSS transition. The transform is set imperatively (not via the style
    // prop) so gesture dragging can move it without React re-renders.
    indicator.style.removeProperty("transition");
    indicator.style.transform = `translateX(${activeIndex * 100}%)`;
  }, [activeIndex, activeIndicatorRef]);

  return (
    <div className="shrink-0 border-b border-line/70 bg-canvas/70 px-2 py-1.5 sm:px-3">
      <div
        role="tablist"
        aria-label="功能分区"
        className="relative mx-auto flex w-full max-w-lg rounded-2xl border border-line bg-surface p-1 shadow-sm"
      >
        <div
          ref={activeIndicatorRef}
          aria-hidden="true"
          className="pointer-events-none absolute bottom-1 left-1 top-1 rounded-xl bg-accent-soft transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform"
          style={{
            width: `calc((100% - 0.5rem) / ${ITEMS.length})`,
          }}
        />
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
                "relative z-10 flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-xl px-2 py-2 text-xs font-medium transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50",
                active
                  ? "text-accent"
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
