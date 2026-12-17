import type { ChatFile, ChatStreamEvent } from "@/lib/types";

interface FrameBoundary {
  start: number;
  end: number;
}

function findFrameBoundary(buffer: string): FrameBoundary | null {
  const lf = buffer.indexOf("\n\n");
  const crlf = buffer.indexOf("\r\n\r\n");
  if (lf === -1 && crlf === -1) return null;
  if (crlf !== -1 && (lf === -1 || crlf < lf)) {
    return { start: crlf, end: crlf + 4 };
  }
  return { start: lf, end: lf + 2 };
}

function parseFrame(frame: string): ChatStreamEvent | null {
  const dataLines: string[] = [];
  for (const rawLine of frame.split(/\r?\n/)) {
    if (!rawLine.startsWith("data:")) continue;
    const data = rawLine.slice(5).trimStart();
    if (data) dataLines.push(data);
  }
  if (dataLines.length === 0) return null;
  const payload = dataLines.join("\n").trim();
  if (!payload) return null;
  if (payload === "[DONE]") return { type: "done" };
  try {
    const parsed: unknown = JSON.parse(payload);
    if (!parsed || typeof parsed !== "object") return null;
    const value = parsed as Record<string, unknown>;
    if (value.type === "delta" && typeof value.text === "string") {
      return { type: "delta", text: value.text };
    }
    if (value.type === "done") return { type: "done" };
    if (value.type === "error") {
      return {
        type: "error",
        message: typeof value.message === "string" ? value.message : "模型服务返回了错误。",
      };
    }
    if (value.type === "file" && value.file && typeof value.file === "object") {
      const file = value.file as Record<string, unknown>;
      if (
        typeof file.id === "string" &&
        typeof file.url === "string" &&
        typeof file.name === "string" &&
        typeof file.mime === "string"
      ) {
        return {
          type: "file",
          file: {
            id: file.id,
            url: file.url,
            name: file.name,
            mime: file.mime,
            bytes: typeof file.bytes === "number" ? file.bytes : 0,
          },
        };
      }
    }
  } catch {
    /* Ignore malformed frames; the next one may still be valid. */
  }
  return null;
}

/**
 * Parse the SSE response from POST /api/chat. Returns a structured failure
 * instead of throwing for server-side stream errors; network and abort errors
 * still reject so the caller can distinguish them from a model error.
 */
export async function readChatStream(
  response: Response,
  onDelta: (text: string) => void,
  onFile?: (file: ChatFile) => void,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!response.body) return { ok: false, error: "连接中断，请重试。" };
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  function handle(event: ChatStreamEvent): { ok: true } | { ok: false; error: string } | null {
    if (event.type === "delta" && event.text) {
      onDelta(event.text);
      return null;
    }
    if (event.type === "file" && event.file) {
      onFile?.(event.file);
      return null;
    }
    if (event.type === "done") return { ok: true };
    if (event.type === "error") {
      return { ok: false, error: event.message || "模型服务返回了错误。" };
    }
    return null;
  }

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let boundary: FrameBoundary | null;
      while ((boundary = findFrameBoundary(buffer))) {
        const frame = buffer.slice(0, boundary.start);
        buffer = buffer.slice(boundary.end);
        const event = parseFrame(frame);
        if (!event) continue;
        const outcome = handle(event);
        if (outcome) {
          if (!outcome.ok) {
            try {
              await reader.cancel();
            } catch {
              /* Ignore cancellation errors. */
            }
          }
          return outcome;
        }
      }
    }
    if (buffer.trim()) {
      const event = parseFrame(buffer);
      if (event) {
        const outcome = handle(event);
        if (outcome) return outcome;
      }
    }
    return { ok: false, error: "连接中断，回复可能不完整。" };
  } finally {
    try {
      reader.releaseLock();
    } catch {
      /* The reader may already be cancelled. */
    }
  }
}
