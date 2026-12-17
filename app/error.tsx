"use client";

import { useEffect } from "react";
import { RefreshCw } from "lucide-react";

import { LogoMark } from "@/components/Logo";

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[page] render error", error.message);
  }, [error]);

  return (
    <div className="flex min-h-dvh items-center justify-center bg-canvas px-4">
      <div className="flex max-w-md flex-col items-center text-center">
        <LogoMark size="lg" />
        <h1 className="mt-5 text-xl font-semibold tracking-tight text-ink">页面出了点问题</h1>
        <p className="mt-2 text-sm leading-6 text-muted">
          会话数据还在本机。刷新页面通常可以继续使用；如果反复出现，请查看服务端日志。
        </p>
        <button
          type="button"
          onClick={reset}
          className="mt-5 inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-2 text-sm font-medium text-white transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-canvas"
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          重试
        </button>
      </div>
    </div>
  );
}
