export interface CompatibleVideoParams {
  aspect?: string;
  duration?: number;
  resolution?: string;
}

export function openAiVideoSize(aspect: string | undefined, resolution: string | undefined): string | undefined {
  if (!aspect && !resolution) return;
  const portrait = aspect === "9:16";
  if (resolution === "1792×1024") return portrait ? "1024x1792" : "1792x1024";
  return portrait ? "720x1280" : "1280x720";
}

const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};

export function parseCompatibleVideoStatus(body: unknown): {
  status: "pending" | "running" | "done" | "failed";
  progress?: number;
  error?: string;
} {
  const raw = asRecord(body);
  const status = typeof raw.status === "string" ? raw.status.toLowerCase().trim() : "";
  const parsed = typeof raw.progress === "number" ? raw.progress :
    typeof raw.progress === "string" && /^\d+(?:\.\d+)?%?$/.test(raw.progress) ? Number.parseFloat(raw.progress) : NaN;
  const progress = Number.isFinite(parsed) ? Math.max(0, Math.min(100, parsed)) : undefined;
  if (["completed", "done", "succeeded", "success"].includes(status)) return { status: "done", progress: 100 };
  if (["failed", "error", "expired", "cancelled", "canceled"].includes(status)) {
    const message = asRecord(raw.error).message ?? raw.error;
    return { status: "failed", error: status === "cancelled" || status === "canceled" ? "服务商已取消该视频任务。"
      : typeof message === "string" && message.trim() ? message.trim().slice(0, 300) : "视频生成失败。" };
  }
  if (["queued", "pending", "submitted"].includes(status)) return { status: "pending", progress };
  if (["in_progress", "running", "processing"].includes(status)) return { status: "running", progress };
  return { status: "failed", error: "服务商返回了无法识别的视频任务状态。" };
}

export function validVideoTaskId(value: string): boolean {
  return /^[^/\\\s?#\u0000-\u001f\u007f]{1,300}$/u.test(value) && value !== "." && value !== "..";
}

/** Validate the bridge payload before reading or forwarding it. */
export function localVideoImage(value: string) {
  const match = /^data:image\/(jpe?g|png|webp);base64,([a-z0-9+/]+={0,2})$/i.exec(value);
  if (!match || match[2].length % 4 !== 0) return undefined;
  const extension = match[1].toLowerCase().replace("jpg", "jpeg");
  return { mime: "image/" + extension, data: match[2],
    bytes: match[2].length / 4 * 3 - (match[2].endsWith("==") ? 2 : match[2].endsWith("=") ? 1 : 0) };
}
