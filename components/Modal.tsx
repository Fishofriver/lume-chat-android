"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { clsx } from "clsx";

import { useBackHandler } from "@/lib/client/back";

interface ModalProps {
  open: boolean;
  title: string;
  onClose: () => void;
  dismissible?: boolean;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}

/**
 * Native <dialog> gives us focus trapping, Escape-to-close and an accessible
 * modal for free. We only synchronize the `open` prop with showModal().
 */
export function Modal({ open, title, onClose, dismissible = true, children, className, bodyClassName }: ModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useBackHandler(() => { if (dismissible) onClose(); }, open);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      className={`m-auto w-[min(92vw,32rem)] max-h-[min(88dvh,760px)] overflow-hidden rounded-3xl border border-line bg-surface p-0 text-ink shadow-2xl backdrop:bg-black/45 backdrop:backdrop-blur-[2px] ${className ?? ""}`}
      onCancel={(event) => {
        event.preventDefault();
        if (dismissible) onClose();
      }}
      onMouseDown={(event) => {
        if (dismissible && event.target === event.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[min(88dvh,760px)] flex-col">
        <header className="flex shrink-0 items-center justify-between gap-4 border-b border-line/70 px-5 py-4">
          <h2 id={titleId} className="text-base font-semibold tracking-tight text-ink">
            {title}
          </h2>
          {dismissible ? <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="grid h-8 w-8 place-items-center rounded-lg text-muted transition hover:bg-black/5 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:hover:bg-white/10"
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button> : null}
        </header>
        <div className={clsx("min-h-0 flex-1", bodyClassName ?? "overflow-y-auto")}>{children}</div>
      </div>
    </dialog>
  );
}
