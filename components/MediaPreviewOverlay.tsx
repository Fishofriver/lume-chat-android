"use client";

import { useEffect } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

import { useBackHandler } from "@/lib/client/back";
import { mediaFileDisplayName } from "@/lib/client/media-library";
import type { MediaLibraryItem } from "@/lib/types";

/**
 * Full-screen preview for media saved in the global media library.
 * Mirrors the chat image preview (portal + fixed backdrop) and works for both
 * images and videos.
 */
export function MediaPreviewOverlay({
  item,
  onClose,
}: {
  item: MediaLibraryItem | null;
  onClose: () => void;
}) {
  useBackHandler(onClose, Boolean(item));

  useEffect(() => {
    if (!item) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [item, onClose]);

  if (!item || typeof document === "undefined") return null;
  const name = item.prompt || mediaFileDisplayName(item.file);

  return createPortal(
    <div
      className="fixed inset-0 z-[200] flex flex-col bg-black/95"
      role="dialog"
      aria-modal="true"
      aria-label={name}
      onClick={onClose}
    >
      <div
        className="flex items-center justify-between gap-3 px-4 pb-2 pt-[max(0.75rem,env(safe-area-inset-top))] text-white"
        onClick={(event) => event.stopPropagation()}
      >
        <span className="min-w-0 truncate text-sm">{name}</span>
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭媒体预览"
          className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white/10 text-white transition hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {item.kind === "video" ? (
          <video
            src={item.file.url}
            controls
            playsInline
            autoPlay
            preload="metadata"
            className="max-h-full max-w-full bg-black"
            onClick={(event) => event.stopPropagation()}
          >
            无法播放这个视频。
          </video>
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={item.file.url}
            alt={name}
            className="max-h-full max-w-full object-contain"
            onClick={(event) => event.stopPropagation()}
          />
        )}
      </div>
    </div>,
    document.body,
  );
}
