"use client";

import { useEffect, useRef } from "react";

type BackHandler = () => void;

const backHandlers: BackHandler[] = [];

function notifyNativeBackState(): void {
  try {
    window.LumeBackBridge?.setBackAvailable(backHandlers.length > 0);
  } catch {
    /* Browser previews do not expose the native bridge. */
  }
}

function installBridge(): void {
  if (typeof window === "undefined") return;
  if (!window.__lumeHandleBack) {
    window.__lumeHandleBack = () => {
      const handler = backHandlers[backHandlers.length - 1];
      if (!handler) return false;
      handler();
      return true;
    };
  }
  notifyNativeBackState();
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
    notifyNativeBackState();
    return () => {
      const index = backHandlers.lastIndexOf(entry);
      if (index !== -1) backHandlers.splice(index, 1);
      notifyNativeBackState();
    };
  }, [enabled]);
}

// Bind the existing content back-handler stack to the native system back
// dispatcher as early as possible and re-sync whenever the page becomes
// active again (the WebView may outlive an Activity recreation).
if (typeof window !== "undefined") {
  installBridge();
  window.addEventListener("pageshow", notifyNativeBackState);
  window.addEventListener("focus", notifyNativeBackState);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) notifyNativeBackState();
  });
}

declare global {
  interface Window {
    __lumeHandleBack?: () => boolean;
    LumeBackBridge?: {
      setBackAvailable(available: boolean): void;
    };
  }
}
