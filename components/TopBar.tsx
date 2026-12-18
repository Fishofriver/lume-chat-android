"use client";

import { Menu } from "lucide-react";

import { LogoMark } from "@/components/Logo";

interface TopBarProps {
  title: string;
  onOpenSidebar: () => void;
  showMenu?: boolean;
}

export function TopBar({ title, onOpenSidebar, showMenu = true }: TopBarProps) {
  return (
    <header className="flex h-14 shrink-0 items-center gap-2 border-b border-line/70 bg-canvas/85 px-2 backdrop-blur sm:px-3">
      {showMenu ? (
        <button
          type="button"
          onClick={onOpenSidebar}
          aria-label="打开会话列表"
          className="grid h-9 w-9 place-items-center rounded-xl text-muted transition hover:bg-black/5 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent lg:hidden dark:hover:bg-white/[0.07]"
        >
          <Menu className="h-[18px] w-[18px]" aria-hidden="true" />
        </button>
      ) : null}

      <div className="flex min-w-0 flex-1 items-center gap-2">
        <LogoMark size="xs" className="hidden sm:block lg:hidden" />
        <h1 className="truncate text-sm font-semibold tracking-[-0.01em] text-ink">
          {title}
        </h1>
      </div>
    </header>
  );
}
