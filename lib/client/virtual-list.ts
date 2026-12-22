import type { ChatMessage } from "@/lib/types";

/**
 * Extra viewport height rendered above and below the visible window. Keeping a
 * little overscan makes quick scrolls and momentum scrolling feel continuous.
 */
export const VIRTUAL_OVERSCAN = 600;

/** Number of rows rendered before the scroll container is measured. */
export const VIRTUAL_INITIAL_WINDOW = 24;

export interface VirtualRange {
  /** First message index included in the rendered slice. */
  start: number;
  /** Exclusive end index of the rendered slice. */
  end: number;
  /** Height reserved above the rendered slice. */
  topHeight: number;
  /** Height reserved below the rendered slice. */
  bottomHeight: number;
  /** Sum of all message heights (measured or estimated). */
  totalHeight: number;
}

const estimates = new WeakMap<ChatMessage, number>();

function weightedLength(text: string): number {
  let units = 0;
  for (let i = 0; i < text.length; i += 1) {
    units += text.charCodeAt(i) > 255 ? 1 : 0.55;
  }
  return units;
}

/**
 * Rough height used until a row has actually been measured. ChatItem only
 * needs to be close for smooth initial placement: once a row mounts its real
 * height replaces this estimate.
 */
export function estimateMessageHeight(message: ChatMessage): number {
  const cached = estimates.get(message);
  if (cached !== undefined) return cached;
  const isUser = message.role === "user";
  let height = isUser ? 78 : 104;
  if (message.reasoning) height += 34;
  const lines = Math.max(1, Math.ceil(weightedLength(message.content ?? "") / 22));
  height += Math.min(lines, 120) * 24;
  if (message.toolCalls?.length) height += Math.min(message.toolCalls.length, 8) * 44;
  if (message.error) height += 34;
  const files = (message.attachments?.length ?? 0) + (message.files?.length ?? 0);
  if (files > 0) height += Math.min(files, 3) * 120;
  const result = Math.round(Math.max(isUser ? 64 : 84, Math.min(height, 12000)));
  estimates.set(message, result);
  return result;
}

/**
 * Compute the rendered slice for a variable-height message list.
 *
 * The returned height split is consistent with the rendered slice: replacing
 * the hidden messages with two fixed-height spacers yields exactly
 * `totalHeight`, so the scrollbar does not jump while the window changes.
 */
export function computeVirtualRange(
  messages: ChatMessage[],
  heights: ReadonlyMap<string, number>,
  scrollTop: number,
  viewportHeight: number,
  overscan: number = VIRTUAL_OVERSCAN,
): VirtualRange {
  const count = messages.length;
  if (count === 0) {
    return { start: 0, end: 0, topHeight: 0, bottomHeight: 0, totalHeight: 0 };
  }
  const heightAt = (index: number): number => {
    const message = messages[index];
    const measured = heights.get(message.id);
    return measured !== undefined && measured > 0
      ? measured
      : estimateMessageHeight(message);
  };
  let totalHeight = 0;
  for (let i = 0; i < count; i += 1) totalHeight += heightAt(i);

  const safeViewport = Math.max(1, viewportHeight);
  const maxScroll = Math.max(0, totalHeight - safeViewport);
  const viewTop = Math.min(Math.max(0, scrollTop), maxScroll);
  const viewBottom = Math.min(totalHeight, viewTop + safeViewport);
  const windowTop = Math.max(0, viewTop - Math.max(0, overscan));
  const windowBottom = Math.min(totalHeight, viewBottom + Math.max(0, overscan));

  let start = 0;
  let topHeight = 0;
  while (start < count) {
    const next = topHeight + heightAt(start);
    if (next > windowTop) break;
    topHeight = next;
    start += 1;
  }
  // scrollTop is clamped to maxScroll, so at least one row intersects the
  // viewport; guard anyway for zero-height edge cases.
  if (start >= count) start = count - 1;

  let end = start;
  let bottom = topHeight;
  while (end < count && bottom < windowBottom) {
    bottom += heightAt(end);
    end += 1;
  }
  if (end === start) {
    end = Math.min(count, start + 1);
    bottom = topHeight + heightAt(start);
  }
  return {
    start,
    end,
    topHeight,
    bottomHeight: Math.max(0, totalHeight - bottom),
    totalHeight,
  };
}
