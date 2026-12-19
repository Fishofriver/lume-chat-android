"use client";

import { useCallback, useEffect, useRef, type TouchEvent as ReactTouchEvent } from "react";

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
}

interface UseHorizontalSwipeOptions {
  enabled: boolean;
  insets?: GestureInsets;
  threshold?: number;
  onSwipe: (info: SwipeInfo) => void;
}

const EXCLUDED_SELECTOR = [
  "input",
  "textarea",
  "button",
  "a",
  "select",
  "label",
  "summary",
  "video",
  "audio",
  "[contenteditable='true']",
  "[role='slider']",
  "[role='tab']",
  "[role='dialog']",
  "[role='switch']",
  "[data-swipe-ignore]",
].join(",");

function shouldIgnoreTouch(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return true;
  if (target.closest(EXCLUDED_SELECTOR)) return true;
  let element: Element | null = target;
  while (element && element !== document.body) {
    if (element.tagName === "PRE" || element.classList.contains("katex-display")) {
      return true;
    }
    if (element instanceof HTMLElement) {
      const style = window.getComputedStyle(element);
      if (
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

type Axis = "none" | "x" | "y";

export function useHorizontalSwipe({
  enabled,
  insets = ZERO_GESTURE_INSETS,
  threshold = 56,
  onSwipe,
}: UseHorizontalSwipeOptions) {
  const startRef = useRef<{
    x: number;
    y: number;
    axis: Axis;
  } | null>(null);
  const suppressClickRef = useRef(false);
  const suppressTimerRef = useRef<number | null>(null);
  const onSwipeRef = useRef(onSwipe);
  const insetsRef = useRef(insets);

  useEffect(() => {
    onSwipeRef.current = onSwipe;
  }, [onSwipe]);

  useEffect(() => {
    insetsRef.current = insets;
  }, [insets]);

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

  const onTouchStart = useCallback(
    (event: ReactTouchEvent) => {
      if (!enabled || event.touches.length !== 1) {
        startRef.current = null;
        return;
      }
      const touch = event.touches[0];
      const edge = insetsRef.current;
      // Leave the system gesture edge zones to Android's predictive back.
      if (edge.left > 0 && touch.clientX < edge.left + 4) {
        startRef.current = null;
        return;
      }
      if (edge.right > 0 && touch.clientX > window.innerWidth - edge.right - 4) {
        startRef.current = null;
        return;
      }
      if (shouldIgnoreTouch(event.target)) {
        startRef.current = null;
        return;
      }
      startRef.current = { x: touch.clientX, y: touch.clientY, axis: "none" };
    },
    [enabled],
  );

  const onTouchMove = useCallback((event: ReactTouchEvent) => {
    const start = startRef.current;
    if (!start) return;
    if (event.touches.length !== 1) {
      startRef.current = null;
      return;
    }
    const touch = event.touches[0];
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (start.axis === "none") {
      if (Math.abs(dx) < 9 && Math.abs(dy) < 9) return;
      start.axis = Math.abs(dx) > Math.abs(dy) * 1.25 ? "x" : "y";
    }
  }, []);

  const finish = useCallback(
    (event: ReactTouchEvent) => {
      const start = startRef.current;
      startRef.current = null;
      if (!start || start.axis !== "x" || event.changedTouches.length === 0) {
        return;
      }
      const touch = event.changedTouches[0];
      const dx = touch.clientX - start.x;
      if (Math.abs(dx) < threshold) return;
      suppressClickRef.current = true;
      if (suppressTimerRef.current !== null) {
        window.clearTimeout(suppressTimerRef.current);
      }
      suppressTimerRef.current = window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 400);
      onSwipeRef.current({
        direction: dx < 0 ? "left" : "right",
        startX: start.x,
        startY: start.y,
        width: window.innerWidth,
        deltaX: dx,
      });
    },
    [threshold],
  );

  const onTouchEnd = useCallback(
    (event: ReactTouchEvent) => finish(event),
    [finish],
  );

  const onTouchCancel = useCallback(() => {
    startRef.current = null;
  }, []);

  return {
    onTouchStart,
    onTouchMove,
    onTouchEnd,
    onTouchCancel,
  };
}
