"use client";

import { useEffect, useState } from "react";

import type { ChatMessage } from "@/lib/types";
import { MessageItem } from "@/components/MessageItem";

interface MessageListProps {
  messages: ChatMessage[];
  conversationTitle: string;
  busy: boolean;
  onRegenerate: (messageId: string) => void;
  onEditSubmit: (messageId: string, content: string) => void;
  onContinue?: (messageId: string) => void;
  onBranch?: (messageId: string) => void;
  onSummarizeSkill?: (messageId: string) => void;
  summarizingSkillId?: string | null;
}

const VISIBLE_WINDOW = 40;

export function MessageList({
  messages,
  conversationTitle,
  busy,
  onRegenerate,
  onEditSubmit,
  onContinue,
  onBranch,
  onSummarizeSkill,
  summarizingSkillId,
}: MessageListProps) {
  const [visibleCount, setVisibleCount] = useState(VISIBLE_WINDOW);
  useEffect(() => {
    setVisibleCount(VISIBLE_WINDOW);
  }, [conversationTitle]);
  const hiddenCount = Math.max(0, messages.length - visibleCount);
  const shown = hiddenCount > 0 ? messages.slice(hiddenCount) : messages;
  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-4 pt-2 sm:px-6">
      {hiddenCount > 0 ? (
        <div className="flex justify-center pb-2">
          <button
            type="button"
            onClick={() => setVisibleCount((count) => count + VISIBLE_WINDOW)}
            className="rounded-full border border-line bg-surface px-3 py-1.5 text-xs text-muted transition hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            显示更早的 {hiddenCount} 条消息
          </button>
        </div>
      ) : null}
      {shown.map((message, index) => {
        const isLast = hiddenCount + index === messages.length - 1;
        const canRegenerate =
          message.role === "assistant" &&
          isLast &&
          !busy &&
          message.status !== "streaming";
        return (
          <MessageItem
            key={message.id}
            message={message}
            conversationTitle={conversationTitle}
            busy={busy}
            canEdit={message.role === "user" && !busy}
            canRegenerate={canRegenerate}
            onRegenerate={onRegenerate}
            onEditSubmit={onEditSubmit}
            onContinue={
              onContinue && !busy && message.role === "assistant" && isLast
                ? onContinue
                : undefined
            }
            onBranch={onBranch && !busy ? onBranch : undefined}
            onSummarizeSkill={onSummarizeSkill}
            summarizingSkill={summarizingSkillId === message.id}
          />
        );
      })}
    </div>
  );
}
