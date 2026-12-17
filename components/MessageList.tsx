import type { ChatMessage } from "@/lib/types";
import { MessageItem } from "@/components/MessageItem";

interface MessageListProps {
  messages: ChatMessage[];
  conversationTitle: string;
  busy: boolean;
  onRegenerate: (messageId: string) => void;
  onEditSubmit: (messageId: string, content: string) => void;
}

export function MessageList({
  messages,
  conversationTitle,
  busy,
  onRegenerate,
  onEditSubmit,
}: MessageListProps) {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-4 pt-2 sm:px-6">
      {messages.map((message, index) => {
        const isLast = index === messages.length - 1;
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
          />
        );
      })}
    </div>
  );
}
