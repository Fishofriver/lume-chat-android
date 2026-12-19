"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft } from "lucide-react";

import { useBackHandler } from "@/lib/client/back";
import { getSystemGestureInsets } from "@/lib/client/shell";
import {
  useHorizontalSwipe,
  ZERO_GESTURE_INSETS,
  type GestureInsets,
} from "@/lib/client/use-swipe-gesture";

interface FullScreenPageProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  right?: ReactNode;
  /** Horizontal in-page swipe: right = go back one step, left = next item. */
  onSwipeRight?: () => void;
  onSwipeLeft?: () => void;
}

export function FullScreenPage({
  title,
  onClose,
  children,
  right,
  onSwipeRight,
  onSwipeLeft,
}: FullScreenPageProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [insets, setInsets] = useState<GestureInsets>(ZERO_GESTURE_INSETS);

  useBackHandler(onClose, true);

  useEffect(() => {
    let alive = true;
    const refresh = () => {
      void getSystemGestureInsets().then((next) => {
        if (alive) setInsets(next);
      });
    };
    refresh();
    window.addEventListener("resize", refresh);
    window.addEventListener("orientationchange", refresh);
    return () => {
      alive = false;
      window.removeEventListener("resize", refresh);
      window.removeEventListener("orientationchange", refresh);
    };
  }, []);

  useHorizontalSwipe({
    enabled: Boolean(onSwipeRight || onSwipeLeft),
    targetRef: rootRef,
    insets,
    onSwipeEnd: ({ direction, committed }) => {
      if (!committed) return;
      if (direction === "right") onSwipeRight?.();
      else onSwipeLeft?.();
    },
  });

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="lume-page-enter fixed inset-0 z-[60] flex flex-col touch-pan-y bg-canvas text-ink"
    >
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-line/70 bg-canvas/90 px-2 backdrop-blur sm:px-3">
        <button
          type="button"
          onClick={onClose}
          aria-label="返回"
          title="返回"
          className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-muted transition hover:bg-black/5 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:hover:bg-white/[0.07]"
        >
          <ArrowLeft className="h-[18px] w-[18px]" aria-hidden="true" />
        </button>
        <h1 className="min-w-0 flex-1 truncate text-sm font-semibold tracking-[-0.01em] text-ink">
          {title}
        </h1>
        {right ? <div className="flex shrink-0 items-center gap-1">{right}</div> : null}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
    </div>
  );
}
