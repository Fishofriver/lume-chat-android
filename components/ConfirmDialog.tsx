"use client";

import { useState } from "react";

import { Modal } from "@/components/Modal";

interface Confirmation {
  title: string;
  description: string;
  onConfirm: () => void;
}

export function useConfirmation() {
  const [pending, setPending] = useState<Confirmation | null>(null);
  const close = () => setPending(null);

  return {
    ask: setPending,
    dialog: (
      <Modal open={pending !== null} title={pending?.title ?? "确认操作"} onClose={close}>
        {pending ? (
          <div className="space-y-5 px-5 py-5">
            <p className="whitespace-pre-line break-words text-sm leading-6 text-muted">
              {pending.description}
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={close}
                className="rounded-xl px-4 py-2 text-sm font-medium text-muted transition hover:bg-surface-2 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => {
                  close();
                  pending.onConfirm();
                }}
                className="rounded-xl bg-danger px-4 py-2 text-sm font-medium text-white transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
              >
                确认
              </button>
            </div>
          </div>
        ) : null}
      </Modal>
    ),
  };
}
