"use client";

import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { ArrowLeft } from "lucide-react";

import { useBackHandler } from "@/lib/client/back";
import { getSystemGestureInsets } from "@/lib/client/shell";
import {
  useHorizontalSwipe,
  ZERO_GESTURE_INSETS,
  type GestureInsets,
  type SwipeEndInfo,
  type SwipeInfo,
} from "@/lib/client/use-swipe-gesture";

/** Imperative handle exposed to pages that own their own inner swipe gestures. */
export interface PageSwipeController {
  start: (info: SwipeInfo) => void;
  move: (info: SwipeInfo) => void;
  end: (info: SwipeEndInfo) => void;
  cancel: () => void;
  /** Slide the page out, then call onClose. */
  close: () => void;
}

interface FullScreenPageProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  right?: ReactNode;
  zIndex?: number;
  /** When provided, the page does not attach its own swipe listener; inner content drives it via this ref. */
  pageSwipeRef?: RefObject<PageSwipeController | null>;
  /** Optional ref to the full-height scroll container, for pages that attach their own swipe listener. */
  bodyRef?: RefObject<HTMLDivElement | null>;
  swipeBack?: boolean;
}

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function FullScreenPage({
  title,
  onClose,
  children,
  right,
  zIndex = 60,
  pageSwipeRef,
  bodyRef,
  swipeBack = true,
}: FullScreenPageProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [insets, setInsets] = useState<GestureInsets>(ZERO_GESTURE_INSETS);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  const draggingRef = useRef(false);
  const closingRef = useRef(false);
  const timersRef = useRef<number[]>([]);

  const clearTimers = () => {
    for (const timer of timersRef.current) window.clearTimeout(timer);
    timersRef.current = [];
  };

  const clearInline = () => {
    const root = rootRef.current;
    if (!root) return;
    root.style.removeProperty("transition");
    root.style.removeProperty("will-change");
    root.style.removeProperty("transform");
    // Keep the entrance CSS animation disabled once inline drag/closing styles
    // take over; removing this property would replay the entrance keyframes.
    root.style.animation = "none";
    root.style.removeProperty("opacity");
  };

  const animateTo = (targetX: number, duration: number, done?: () => void) => {
    const root = rootRef.current;
    if (!root) {
      done?.();
      return;
    }
    root.style.animation = "none";
    root.style.opacity = "1";
    root.style.willChange = "transform";
    if (duration <= 0) {
      root.style.transition = "none";
      root.style.transform = `translateX(${targetX}px)`;
      if (done) {
        const timer = window.setTimeout(() => {
          done();
        }, 0);
        timersRef.current.push(timer);
      }
      return;
    }
    root.style.transition = `transform ${duration}ms cubic-bezier(0.22, 1, 0.36, 1)`;
    root.style.transform = `translateX(${targetX}px)`;
    if (done) {
      const timer = window.setTimeout(() => {
        done();
      }, duration + 20);
      timersRef.current.push(timer);
    }
  };

  const springBack = () => {
    draggingRef.current = false;
    closingRef.current = false;
    const reduced = prefersReducedMotion();
    animateTo(0, reduced ? 0 : 280, () => {
      clearInline();
    });
  };

  const slideOutAndClose = () => {
    if (closingRef.current) return;
    draggingRef.current = false;
    closingRef.current = true;
    const root = rootRef.current;
    const width = root?.offsetWidth || (typeof window !== "undefined" ? window.innerWidth : 0);
    const reduced = prefersReducedMotion();
    animateTo(width, reduced ? 0 : 230, () => {
      closeRef.current();
      closingRef.current = false;
    });
  };

  const startPageDrag = (info: SwipeInfo) => {
    if (info.direction !== "right" || closingRef.current) return;
    const root = rootRef.current;
    if (!root) return;
    clearTimers();
    clearInline();
    draggingRef.current = true;
    root.style.animation = "none";
    root.style.opacity = "1";
    root.style.transition = "none";
    root.style.willChange = "transform";
    root.style.transform = "translateX(0px)";
  };

  const movePageDrag = (info: SwipeInfo) => {
    if (!draggingRef.current) return;
    const root = rootRef.current;
    if (!root) return;
    const width = root.offsetWidth || (typeof window !== "undefined" ? window.innerWidth : 0);
    const dx = Math.min(Math.max(0, info.deltaX), width);
    root.style.transform = `translateX(${dx}px)`;
  };

  const endPageDrag = (info: SwipeEndInfo) => {
    if (!draggingRef.current) return;
    const root = rootRef.current;
    const width = root?.offsetWidth || (typeof window !== "undefined" ? window.innerWidth : 0);
    const dx = Math.max(0, info.deltaX);
    const committed =
      info.direction === "right" &&
      (dx >= Math.min(Math.max(width * 0.28, 72), 160) ||
        (dx > 14 && info.velocityX >= 0.35));
    if (committed) {
      draggingRef.current = false;
      closingRef.current = true;
      const reduced = prefersReducedMotion();
      animateTo(width, reduced ? 0 : 230, () => {
        closeRef.current();
        closingRef.current = false;
      });
    } else {
      springBack();
    }
  };

  const cancelPageDrag = () => {
    if (!draggingRef.current) return;
    springBack();
  };

  const controllerRef = useRef<PageSwipeController | null>(null);
  if (!controllerRef.current) {
    controllerRef.current = {
      start: (info) => startPageDrag(info),
      move: (info) => movePageDrag(info),
      end: (info) => endPageDrag(info),
      cancel: () => cancelPageDrag(),
      close: () => slideOutAndClose(),
    };
  }

  const requestBack = () => {
    if (closingRef.current) return;
    slideOutAndClose();
  };

  useBackHandler(() => requestBack(), true);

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

  useEffect(() => {
    if (!pageSwipeRef) return;
    pageSwipeRef.current = controllerRef.current;
    return () => {
      if (pageSwipeRef.current === controllerRef.current) {
        pageSwipeRef.current = null;
      }
    };
  }, [pageSwipeRef]);

  useEffect(
    () => () => {
      clearTimers();
      draggingRef.current = false;
      closingRef.current = false;
    },
    [],
  );

  useHorizontalSwipe({
    enabled: swipeBack && !pageSwipeRef,
    targetRef: rootRef,
    insets,
    onSwipeStart: (info) => controllerRef.current?.start(info),
    onSwipeMove: (info) => controllerRef.current?.move(info),
    onSwipeEnd: (info) => controllerRef.current?.end(info),
    onSwipeCancel: () => controllerRef.current?.cancel(),
  });

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="lume-page-enter fixed inset-0 flex flex-col touch-pan-y overflow-hidden bg-canvas text-ink"
      style={{ zIndex }}
    >
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-line/70 bg-canvas/90 px-2 backdrop-blur sm:px-3">
        <button
          type="button"
          onClick={requestBack}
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
      <div ref={bodyRef} className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
        {children}
      </div>
    </div>
  );
}
