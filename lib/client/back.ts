"use client";

import { useEffect, useRef } from "react";

type BackHandler = () => void;

const backHandlers: BackHandler[] = [];

function installBridge(): void {
  if (typeof window === "undefined" || window.__lumeHandleBack) return;
  window.__lumeHandleBack = () => {
    const handler = backHandlers[backHandlers.length - 1];
    if (!handler) return false;
    handler();
    return true;
  };
}

export function useBackHandler(handler: () => void, enabled = true): void {
  const handlerRef = useRef(handler);

  useEffect(() => {
    handlerRef.current = handler;
  }, [handler]);

  useEffect(() => {
    if (!enabled) return;
    installBridge();
    const entry = () => handlerRef.current();
    backHandlers.push(entry);
    return () => {
      const index = backHandlers.lastIndexOf(entry);
      if (index !== -1) backHandlers.splice(index, 1);
    };
  }, [enabled]);
}

declare global {
  interface Window {
    __lumeHandleBack?: () => boolean;
  }
}
