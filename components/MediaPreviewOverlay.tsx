"use client";

import { useEffect } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

import { ImageViewer } from "@/components/ImageViewer";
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
  const videoOpen = item?.kind === "video";
  useBackHandler(onClose, videoOpen);

  useEffect(() => {
    if (!videoOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [videoOpen, onClose]);

  if (!item || typeof document === "undefined") return null;
  const name = item.prompt || mediaFileDisplayName(item.file);
  if (item.kind === "image") {
    return <ImageViewer key={item.file.url} src={item.file.url} name={name} onClose={onClose} />;
  }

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
      </div>
    </div>,
    document.body,
  );
}
