"use client";

import { useEffect, useRef, type RefObject } from "react";

export interface GestureInsets {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export const ZERO_GESTURE_INSETS: GestureInsets = {
  left: 0,
  right: 0,
  top: 0,
  bottom: 0,
};

export interface SwipeInfo {
  direction: "left" | "right";
  startX: number;
  startY: number;
  width: number;
  deltaX: number;
  deltaY: number;
}

export interface SwipeEndInfo extends SwipeInfo {
  committed: boolean;
  velocityX: number;
}

export interface UseHorizontalSwipeOptions {
  enabled: boolean;
  targetRef: RefObject<HTMLElement | null>;
  /** Ignore touches whose target is inside this selector (e.g. an area handled by another swipe instance). */
  ignoreSelector?: string;
  insets?: GestureInsets;
  /** Distance (px) needed to commit the swipe. */
  threshold?: number;
  /** A quick flick above this speed (px/ms) also commits. */
  minVelocity?: number;
  /** Axis-lock slop in px before deciding horizontal vs vertical. */
  slop?: number;
  onSwipeStart?: (info: SwipeInfo) => void;
  onSwipeMove?: (info: SwipeInfo) => void;
  onSwipeEnd?: (info: SwipeEndInfo) => void;
  onSwipeCancel?: (info: SwipeInfo) => void;
}

const EXCLUDED_SELECTOR = [
  "input",
  "textarea",
  "select",
  "video",
  "audio",
  "[contenteditable='true']",
  "[role='slider']",
  "[role='switch']",
  "[data-swipe-ignore]",
].join(",");

function shouldIgnoreTouch(target: EventTarget | null, node: HTMLElement): boolean {
  if (!(target instanceof Element)) return true;
  if (target.closest(EXCLUDED_SELECTOR)) return true;
  const allowHorizontal = target.closest("[data-swipe-allow]") !== null;
  // A full-screen page itself may be a dialog container and its inner content
  // may attach the swipe listener, so only ignore a dialog that does not
  // contain the swipe target (i.e. a nested modal on top of the page).
  const dialog = target.closest("dialog, [role='dialog']");
  if (dialog && !dialog.contains(node)) return true;
  let element: Element | null = target;
  while (element && element !== document.body) {
    if (element.tagName === "PRE" || element.classList.contains("katex-display")) {
      return true;
    }
    if (element instanceof HTMLElement) {
      const style = window.getComputedStyle(element);
      if (
        !allowHorizontal &&
        (style.overflowX === "auto" || style.overflowX === "scroll") &&
        element.scrollWidth > element.clientWidth + 4
      ) {
        return true;
      }
    }
    element = element.parentElement;
  }
  return false;
}

interface ActiveSwipe {
  startX: number;
  startY: number;
  width: number;
  axis: "none" | "x" | "y";
  lastX: number;
  lastTime: number;
  samples: { x: number; t: number }[];
}

function buildInfo(start: ActiveSwipe, dx: number, dy: number): SwipeInfo {
  return {
    direction: dx < 0 ? "left" : "right",
    startX: start.startX,
    startY: start.startY,
    width: start.width,
    deltaX: dx,
    deltaY: dy,
  };
}

export function useHorizontalSwipe({
  enabled,
  targetRef,
  ignoreSelector,
  insets = ZERO_GESTURE_INSETS,
  threshold = 48,
  minVelocity = 0.35,
  slop = 6,
  onSwipeStart,
  onSwipeMove,
  onSwipeEnd,
  onSwipeCancel,
}: UseHorizontalSwipeOptions) {
  const optionsRef = useRef<UseHorizontalSwipeOptions>({
    enabled,
    targetRef,
    ignoreSelector,
    insets,
    threshold,
    minVelocity,
    slop,
    onSwipeStart,
    onSwipeMove,
    onSwipeEnd,
    onSwipeCancel,
  });
  optionsRef.current = {
    enabled,
    targetRef,
    ignoreSelector,
    insets,
    threshold,
    minVelocity,
    slop,
    onSwipeStart,
    onSwipeMove,
    onSwipeEnd,
    onSwipeCancel,
  };

  const startRef = useRef<ActiveSwipe | null>(null);
  const suppressClickRef = useRef(false);
  const suppressTimerRef = useRef<number | null>(null);

  useEffect(() => {
    function suppressClick(event: MouseEvent) {
      if (!suppressClickRef.current) return;
      suppressClickRef.current = false;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
    }
    document.addEventListener("click", suppressClick, true);
    return () => {
      document.removeEventListener("click", suppressClick, true);
      if (suppressTimerRef.current !== null) {
        window.clearTimeout(suppressTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const target = targetRef.current;
    if (!enabled || !target) return;
    const swipeTarget: HTMLElement = target;

    function handleStart(event: TouchEvent) {
      const opts = optionsRef.current;
      startRef.current = null;
      if (!opts.enabled || event.touches.length !== 1) return;
      const touch = event.touches[0];
      const edge = opts.insets ?? ZERO_GESTURE_INSETS;
      // Leave the system gesture edge zones to Android's predictive back.
      if (edge.left > 0 && touch.clientX < edge.left + 4) return;
      if (edge.right > 0 && touch.clientX > window.innerWidth - edge.right - 4) {
        return;
      }
      if (
        opts.ignoreSelector &&
        event.target instanceof Element &&
        event.target.closest(opts.ignoreSelector)
      ) {
        return;
      }
      if (shouldIgnoreTouch(event.target, swipeTarget)) return;
      startRef.current = {
        startX: touch.clientX,
        startY: touch.clientY,
        width: window.innerWidth,
        axis: "none",
        lastX: touch.clientX,
        lastTime: performance.now(),
        samples: [{ x: touch.clientX, t: performance.now() }],
      };
    }

    function handleMove(event: TouchEvent) {
      const start = startRef.current;
      if (!start) return;
      const opts = optionsRef.current;
      if (event.touches.length !== 1) {
        startRef.current = null;
        if (start.axis === "x") {
          const touch = event.changedTouches[0] ?? event.touches[0];
          if (touch) {
            opts.onSwipeCancel?.(
              buildInfo(start, touch.clientX - start.startX, touch.clientY - start.startY),
            );
          }
        }
        return;
      }
      const touch = event.touches[0];
      const dx = touch.clientX - start.startX;
      const dy = touch.clientY - start.startY;
      if (start.axis === "none") {
        const slop = opts.slop ?? 6;
        if (Math.abs(dx) < slop && Math.abs(dy) < slop) return;
        start.axis = Math.abs(dx) > Math.abs(dy) * 1.1 ? "x" : "y";
        if (start.axis === "y") return;
        opts.onSwipeStart?.(buildInfo(start, dx, dy));
      }
      if (start.axis !== "x") return;
      // Non-passive listener: keep the page from scrolling/sliding natively while
      // we follow the finger.
      if (event.cancelable) event.preventDefault();
      start.lastX = touch.clientX;
      start.lastTime = performance.now();
      start.samples.push({ x: touch.clientX, t: start.lastTime });
      if (start.samples.length > 6) start.samples.shift();
      opts.onSwipeMove?.(buildInfo(start, dx, dy));
    }

    function suppressNextClick() {
      suppressClickRef.current = true;
      if (suppressTimerRef.current !== null) {
        window.clearTimeout(suppressTimerRef.current);
      }
      suppressTimerRef.current = window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 400);
    }

    function handleEnd(event: TouchEvent) {
      const start = startRef.current;
      startRef.current = null;
      if (!start || start.axis !== "x") return;
      const opts = optionsRef.current;
      const touch = event.changedTouches[0];
      if (!touch) return;
      const dx = touch.clientX - start.startX;
      const dy = touch.clientY - start.startY;
      const now = performance.now();
      const samples = [...start.samples, { x: touch.clientX, t: now }].filter(
        (sample) => now - sample.t <= 140,
      );
      let velocityX = 0;
      if (samples.length >= 2) {
        const first = samples[0];
        const last = samples[samples.length - 1];
        const dt = last.t - first.t;
        if (dt > 0) velocityX = (last.x - first.x) / dt;
      }
      const distance = Math.abs(dx);
      const minVelocity = opts.minVelocity ?? 0.35;
      const threshold = opts.threshold ?? 48;
      const slop = opts.slop ?? 6;
      const flick =
        distance >= 14 &&
        Math.abs(velocityX) >= minVelocity &&
        velocityX * dx > 0;
      const committed = distance >= threshold || flick;
      if (distance > slop * 2 || committed) suppressNextClick();
      const info = buildInfo(start, dx, dy);
      opts.onSwipeEnd?.({ ...info, committed, velocityX });
    }

    function handleCancel(event: TouchEvent) {
      const start = startRef.current;
      startRef.current = null;
      if (!start || start.axis !== "x") return;
      const opts = optionsRef.current;
      const touch = event.changedTouches[0];
      if (touch) {
        opts.onSwipeCancel?.(
          buildInfo(start, touch.clientX - start.startX, touch.clientY - start.startY),
        );
      } else {
        opts.onSwipeCancel?.(buildInfo(start, 0, 0));
      }
    }

    swipeTarget.addEventListener("touchstart", handleStart, { passive: true });
    swipeTarget.addEventListener("touchmove", handleMove, { passive: false });
    swipeTarget.addEventListener("touchend", handleEnd, { passive: true });
    swipeTarget.addEventListener("touchcancel", handleCancel, { passive: true });
    return () => {
      swipeTarget.removeEventListener("touchstart", handleStart);
      swipeTarget.removeEventListener("touchmove", handleMove);
      swipeTarget.removeEventListener("touchend", handleEnd);
      swipeTarget.removeEventListener("touchcancel", handleCancel);
      startRef.current = null;
    };
  }, [enabled, targetRef]);
}
