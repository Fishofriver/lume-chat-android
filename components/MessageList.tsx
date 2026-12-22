"use client";

import { isPlanRecord } from "@/lib/client/task-plan";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";

import type { ChatMessage } from "@/lib/types";
import { MessageItem } from "@/components/MessageItem";
import {
  computeVirtualRange,
  estimateMessageHeight,
  VIRTUAL_INITIAL_WINDOW,
  type VirtualRange,
} from "@/lib/client/virtual-list";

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
  /** Outer chat scroll container; falls back to the nearest scrollable ancestor. */
  scrollRef?: RefObject<HTMLDivElement | null>;
}

function VirtualRow({
  id,
  registerRow,
  children,
}: {
  id: string;
  registerRow: (id: string, element: HTMLDivElement | null) => void;
  children: ReactNode;
}) {
  const setRef = useCallback(
    (element: HTMLDivElement | null) => {
      registerRow(id, element);
    },
    [id, registerRow],
  );
  return (
    <div ref={setRef} data-mid={id} className="lume-virtual-row">
      {children}
    </div>
  );
}

/**
 * Variable-height virtualized message list.
 *
 * Only rows intersecting the scroll viewport (plus an overscan band) are in
 * the DOM. Hidden rows above and below are replaced by fixed-height spacers,
 * so even very long conversations keep a stable scrollbar and full history is
 * reachable by scrolling continuously.
 */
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
  scrollRef,
}: MessageListProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const scrollElRef = useRef<HTMLElement | null>(null);
  const heightsRef = useRef<Map<string, number>>(new Map());
  const rowElsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const resizeObserverRef = useRef<ResizeObserver | null>(null);
  const estimatesRef = useRef<Map<string, number>>(new Map());
  const [viewport, setViewport] = useState<{
    scrollTop: number;
    height: number;
  } | null>(null);
  const [measureVersion, setMeasureVersion] = useState(0);

  // Refresh rough estimates only when the message array changes; the real
  // heights live in heightsRef once a row has been measured.
  const estimates = useMemo(() => {
    const map = new Map<string, number>();
    for (const message of messages) {
      map.set(message.id, estimateMessageHeight(message));
    }
    estimatesRef.current = map;
    return map;
  }, [messages]);

  // Locate the scroll container and track its viewport with rAF throttling.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let target: HTMLElement | null = scrollRef?.current ?? null;
    if (!target) {
      let ancestor = container.parentElement;
      while (ancestor) {
        const style = window.getComputedStyle(ancestor);
        if (style.overflowY === "auto" || style.overflowY === "scroll") {
          target = ancestor;
          break;
        }
        ancestor = ancestor.parentElement;
      }
    }
    if (!target) return;
    scrollElRef.current = target;

    let frame = 0;
    const scheduleRead = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const element = scrollElRef.current;
        if (!element) return;
        setViewport((previous) => {
          const next = { scrollTop: element.scrollTop, height: element.clientHeight };
          return previous &&
            previous.scrollTop === next.scrollTop &&
            previous.height === next.height
            ? previous
            : next;
        });
      });
    };

    // Wait one frame so the chat's own scroll-to-bottom effect runs first and
    // we do not briefly render the top of a conversation that opens at the end.
    scheduleRead();
    target.addEventListener("scroll", scheduleRead, { passive: true });
    window.addEventListener("resize", scheduleRead);
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(scheduleRead);
      observer.observe(target);
    }
    return () => {
      target.removeEventListener("scroll", scheduleRead);
      window.removeEventListener("resize", scheduleRead);
      observer?.disconnect();
      if (frame) cancelAnimationFrame(frame);
      if (scrollElRef.current === target) scrollElRef.current = null;
    };
  }, [scrollRef]);

  const measureRow = useCallback((id: string, element: HTMLDivElement) => {
    const height = element.getBoundingClientRect().height;
    if (!(height > 0)) return;
    const previous =
      heightsRef.current.get(id) ?? estimatesRef.current.get(id);
    if (previous !== undefined && Math.abs(previous - height) < 0.5) return;
    const scrollEl = scrollElRef.current;
    if (scrollEl && previous !== undefined) {
      const top =
        element.getBoundingClientRect().top - scrollEl.getBoundingClientRect().top;
      // Rows above the viewport push the visible content when their height
      // changes; compensate the scroll offset so the reader's position stays
      // anchored instead of jumping.
      if (top < 0) scrollEl.scrollTop += height - previous;
    }
    heightsRef.current.set(id, height);
    setMeasureVersion((value) => value + 1);
  }, []);

  const registerRow = useCallback(
    (id: string, element: HTMLDivElement | null) => {
      const existing = rowElsRef.current.get(id) ?? null;
      if (existing && existing !== element) {
        resizeObserverRef.current?.unobserve(existing);
        rowElsRef.current.delete(id);
      }
      if (element) {
        rowElsRef.current.set(id, element);
        resizeObserverRef.current?.observe(element);
        measureRow(id, element);
      }
    },
    [measureRow],
  );

  useEffect(() => {
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const element = entry.target;
        if (!(element instanceof HTMLDivElement)) continue;
        const id = element.dataset.mid;
        if (id) measureRow(id, element);
      }
    });
    resizeObserverRef.current = observer;
    for (const element of rowElsRef.current.values()) observer.observe(element);
    return () => {
      observer.disconnect();
      resizeObserverRef.current = null;
    };
  }, [measureRow]);

  const range = useMemo<VirtualRange>(() => {
    if (messages.length === 0) {
      return { start: 0, end: 0, topHeight: 0, bottomHeight: 0, totalHeight: 0 };
    }
    const heights = heightsRef.current;
    const heightAt = (index: number): number => {
      const message = messages[index];
      return (
        heights.get(message.id) ??
        estimates.get(message.id) ??
        estimateMessageHeight(message)
      );
    };
    if (!viewport) {
      const start = Math.max(0, messages.length - VIRTUAL_INITIAL_WINDOW);
      let topHeight = 0;
      for (let i = 0; i < start; i += 1) topHeight += heightAt(i);
      let totalHeight = topHeight;
      for (let i = start; i < messages.length; i += 1) totalHeight += heightAt(i);
      return {
        start,
        end: messages.length,
        topHeight,
        bottomHeight: 0,
        totalHeight,
      };
    }
    return computeVirtualRange(messages, heights, viewport.scrollTop, viewport.height);
  }, [messages, viewport, measureVersion, estimates]);

  const visible = messages.slice(range.start, range.end);
  return (
    <div
      ref={containerRef}
      data-virtualized="true"
      className="mx-auto w-full max-w-3xl px-4 pb-4 pt-2 sm:px-6"
    >
      {range.topHeight > 0 ? (
        <div aria-hidden="true" style={{ height: range.topHeight }} />
      ) : null}
      {visible.map((message, offset) => {
        const index = range.start + offset;
        const isLast = index === messages.length - 1;
        const planRecord = isPlanRecord(message);
        const canRegenerate =
          !planRecord &&
          message.role === "assistant" &&
          isLast &&
          !busy &&
          message.status !== "streaming";
        return (
          <VirtualRow key={message.id} id={message.id} registerRow={registerRow}>
            <MessageItem
              message={message}
              conversationTitle={conversationTitle}
              busy={busy}
              canEdit={message.role === "user" && !busy}
              canRegenerate={canRegenerate}
              onRegenerate={onRegenerate}
              onEditSubmit={onEditSubmit}
              onContinue={
                onContinue && !planRecord && !busy && message.role === "assistant" && isLast
                  ? onContinue
                  : undefined
              }
              onBranch={onBranch && !busy ? onBranch : undefined}
              onSummarizeSkill={onSummarizeSkill}
              summarizingSkill={summarizingSkillId === message.id}
            />
          </VirtualRow>
        );
      })}
      {range.bottomHeight > 0 ? (
        <div aria-hidden="true" style={{ height: range.bottomHeight }} />
      ) : null}
    </div>
  );
}
