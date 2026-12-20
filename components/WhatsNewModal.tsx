"use client";

import { Modal } from "@/components/Modal";
import { APP_VERSION } from "@/lib/client/app-info";
import type { ReleaseHighlight } from "@/lib/client/whats-new";

interface WhatsNewModalProps {
  open: boolean;
  notes: ReleaseHighlight[];
  onClose: () => void;
}

export function WhatsNewModal({ open, notes, onClose }: WhatsNewModalProps) {
  const newest = notes[notes.length - 1];
  return (
    <Modal
      open={open}
      title={`更新说明 v${newest?.version ?? APP_VERSION}`}
      onClose={onClose}
    >
      <div className="px-5 py-4">
        <p className="text-sm leading-6 text-muted">
          Lume 已更新到 v{APP_VERSION}。以下是最新版本的主要变化：
        </p>
        <div className="mt-4 space-y-4">
          {notes.map((note) => (
            <section key={note.version}>
              {notes.length > 1 ? (
                <p className="text-xs font-semibold text-accent">
                  v{note.version} · {note.title}
                </p>
              ) : (
                <p className="text-xs font-semibold text-ink">{note.title}</p>
              )}
              <ul className="mt-2 space-y-2">
                {note.highlights.map((line, index) => (
                  <li key={index} className="flex gap-2 text-sm leading-6 text-ink">
                    <span
                      className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-accent"
                      aria-hidden="true"
                    />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
        {notes.length > 1 ? (
          <p className="mt-4 text-[11px] leading-5 text-faint">
            其中包含你跳过的旧版本更新内容。
          </p>
        ) : null}
        <div className="mt-5 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 items-center rounded-xl bg-accent px-4 text-xs font-medium text-white transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            开始使用
          </button>
        </div>
      </div>
    </Modal>
  );
}
