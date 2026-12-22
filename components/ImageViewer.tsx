"use client";

import { useCallback, useEffect, useId, useRef, useState, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { Minus, Plus, Scan, X } from "lucide-react";

import { useBackHandler } from "@/lib/client/back";
import {
  constrainImageView, FIT_IMAGE_VIEW, MAX_IMAGE_SCALE, zoomImageView,
  type ImageView, type ZoomPoint,
} from "@/lib/image-zoom";

const metric = (a: ZoomPoint, b: ZoomPoint) => ({
  distance: Math.hypot(a.x - b.x, a.y - b.y),
  center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
});
const controlStyle = "grid h-10 min-w-10 shrink-0 place-items-center rounded-full bg-white/10 px-2 text-white hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white disabled:opacity-40";

export function ImageViewer({ src, name, onClose }: { src: string; name: string; onClose: () => void }) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const viewRef = useRef<ImageView>(FIT_IMAGE_VIEW);
  const points = useRef(new Map<number, ZoomPoint>());
  const [view, setView] = useState<ImageView>(FIT_IMAGE_VIEW);
  const [failed, setFailed] = useState(false);
  useBackHandler(onClose);

  const update = useCallback((next: ImageView) => {
    viewRef.current = next;
    setView(previous => previous.scale === next.scale && previous.x === next.x && previous.y === next.y ? previous : next);
  }, []);

  const bounds = useCallback(() => ({
    viewportWidth: viewportRef.current?.clientWidth ?? 0,
    viewportHeight: viewportRef.current?.clientHeight ?? 0,
    imageWidth: imageRef.current?.clientWidth ?? 0,
    imageHeight: imageRef.current?.clientHeight ?? 0,
  }), []);

  const localPoint = useCallback((x: number, y: number): ZoomPoint => {
    const box = viewportRef.current?.getBoundingClientRect();
    return box ? { x: x - box.left - box.width / 2, y: y - box.top - box.height / 2 } : { x: 0, y: 0 };
  }, []);

  const zoom = useCallback((scale: number, from = { x: 0, y: 0 }, to = from) => {
    update(zoomImageView(viewRef.current, scale, from, to, bounds()));
  }, [bounds, update]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const resize = new ResizeObserver(() => update(constrainImageView(viewRef.current, bounds())));
    resize.observe(viewport);
    const wheel = (event: WheelEvent) => {
      if (!imageRef.current?.naturalWidth) return;
      event.preventDefault();
      const point = localPoint(event.clientX, event.clientY);
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.clientHeight : 1;
      zoom(viewRef.current.scale * Math.exp(-event.deltaY * unit * 0.002), point);
    };
    viewport.addEventListener("wheel", wheel, { passive: false });
    return () => {
      viewport.removeEventListener("wheel", wheel);
      resize.disconnect();
    };
  }, [bounds, localPoint, update, zoom]);

  function start(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || !imageRef.current?.naturalWidth || points.current.size >= 2) return;
    points.current.set(event.pointerId, localPoint(event.clientX, event.clientY));
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const active = points.current;
    const previous = active.get(event.pointerId);
    if (!previous) return;
    const next = localPoint(event.clientX, event.clientY);
    const other = [...active].find(([id]) => id !== event.pointerId)?.[1];
    active.set(event.pointerId, next);
    if (other) {
      const before = metric(previous, other);
      const after = metric(next, other);
      if (before.distance > 0) zoom(viewRef.current.scale * after.distance / before.distance, before.center, after.center);
    } else if (viewRef.current.scale > 1) {
      const current = viewRef.current;
      update(constrainImageView({ ...current, x: current.x + next.x - previous.x, y: current.y + next.y - previous.y }, bounds()));
    }
  }

  function end(event: PointerEvent<HTMLDivElement>) {
    points.current.delete(event.pointerId);
  }

  if (typeof document === "undefined") return null;
  return createPortal(
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      data-swipe-ignore
      className="fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none overflow-hidden border-0 bg-black p-0 text-white backdrop:bg-black"
      onCancel={event => { event.preventDefault(); onClose(); }}
    >
      <div className="flex h-full flex-col">
        <header className="flex shrink-0 items-center gap-2 px-3 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
          <h2 id={titleId} className="min-w-0 flex-1 truncate text-sm" title={name}>{name}</h2>
          <button type="button" className={controlStyle} aria-label="关闭图片预览" onClick={onClose}>
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </header>
        <div
          ref={viewportRef}
          data-image-viewport
          className={`relative mx-2 flex min-h-0 flex-1 touch-none select-none items-center justify-center overflow-hidden ${view.scale > 1 ? "cursor-grab active:cursor-grabbing" : ""}`}
          onPointerDown={start}
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={end}
          onLostPointerCapture={end}
          onDoubleClick={event => {
            if (!imageRef.current?.naturalWidth) return;
            if (viewRef.current.scale > 1) update(FIT_IMAGE_VIEW);
            else zoom(2, localPoint(event.clientX, event.clientY));
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {!failed ? <img
            ref={imageRef}
            src={src}
            alt={name}
            draggable={false}
            referrerPolicy="no-referrer"
            onError={() => setFailed(true)}
            className="pointer-events-none block max-h-full max-w-full object-contain"
            style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}
          /> : <p className="text-sm text-white/75">无法显示这张图片。</p>}
        </div>
        <div className="flex shrink-0 items-center justify-center gap-2 px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]" role="group" aria-label="图片缩放">
          <button type="button" className={controlStyle} aria-label="缩小图片" disabled={failed || view.scale <= 1} onClick={() => zoom(view.scale / 1.5)}>
            <Minus className="h-4 w-4" aria-hidden="true" />
          </button>
          <output className="min-w-12 text-center text-xs tabular-nums" aria-label="缩放比例">{Math.round(view.scale * 100)}%</output>
          <button type="button" className={controlStyle} aria-label="放大图片" disabled={failed || view.scale >= MAX_IMAGE_SCALE} onClick={() => zoom(view.scale * 1.5)}>
            <Plus className="h-4 w-4" aria-hidden="true" />
          </button>
          <button type="button" className={controlStyle} aria-label="重置图片缩放" disabled={failed || view.scale <= 1} onClick={() => update(FIT_IMAGE_VIEW)}>
            <Scan className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </dialog>,
    document.body,
  );
}
