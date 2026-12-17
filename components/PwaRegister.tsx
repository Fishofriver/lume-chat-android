"use client";

import { useEffect } from "react";

/**
 * Registers the installability service worker in production only. The worker
 * is intentionally network-first; it should never cache an old chat shell.
 */
export function PwaRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (!("serviceWorker" in navigator)) return;
    if (window.isSecureContext === false) return;

    const register = () => {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        /* Installation is optional; the chat still works without the worker. */
      });
    };

    if (document.readyState === "complete") {
      register();
      return;
    }
    window.addEventListener("load", register, { once: true });
    return () => window.removeEventListener("load", register);
  }, []);

  return null;
}
