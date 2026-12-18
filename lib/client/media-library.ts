import { newId } from "@/lib/client/storage";
import type { Conversation, MediaFile, MediaLibraryItem } from "@/lib/types";

export const MEDIA_LIBRARY_KEY = "lume.media.library.v1";

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function sanitizeFile(value: unknown): MediaFile | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== "string" || typeof value.url !== "string" || !value.url) return null;
  return {
    id: value.id,
    url: value.url,
    mime: typeof value.mime === "string" ? value.mime : "",
    bytes: typeof value.bytes === "number" && Number.isFinite(value.bytes) ? value.bytes : 0,
  };
}

function mediaKindFromMime(mime: string): "image" | "video" | null {
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("image/")) return "image";
  return null;
}

function sanitizeItem(value: unknown): MediaLibraryItem | null {
  if (!isRecord(value)) return null;
  const file = sanitizeFile(value.file);
  if (!file) return null;
  const kind = value.kind === "video" || value.kind === "image" ? value.kind : mediaKindFromMime(file.mime);
  if (!kind) return null;
  return {
    id: typeof value.id === "string" && value.id ? value.id : newId(),
    kind,
    file,
    ...(typeof value.prompt === "string" ? { prompt: value.prompt } : {}),
    ...(typeof value.note === "string" ? { note: value.note } : {}),
    ...(typeof value.providerName === "string" ? { providerName: value.providerName } : {}),
    ...(typeof value.modelId === "string" ? { modelId: value.modelId } : {}),
    ...(typeof value.conversationId === "string"
      ? { conversationId: value.conversationId }
      : {}),
    createdAt:
      typeof value.createdAt === "number" && Number.isFinite(value.createdAt)
        ? value.createdAt
        : Date.now(),
  };
}

export function collectMediaFromConversations(conversations: Conversation[]): MediaLibraryItem[] {
  const items: MediaLibraryItem[] = [];
  const seen = new Set<string>();
  for (const conversation of conversations) {
    for (const turn of conversation.turns) {
      for (const file of turn.files ?? []) {
        const kind = mediaKindFromMime(file.mime);
        if (!kind || !file.url || seen.has(file.id)) continue;
        seen.add(file.id);
        items.push({
          id: newId(),
          kind,
          file,
          ...(turn.prompt ? { prompt: turn.prompt } : {}),
          ...(turn.note ? { note: turn.note } : {}),
          ...(turn.providerName ? { providerName: turn.providerName } : {}),
          ...(turn.modelId ? { modelId: turn.modelId } : {}),
          conversationId: conversation.id,
          createdAt: turn.createdAt,
        });
      }
    }
    for (const message of conversation.messages) {
      for (const file of message.files ?? []) {
        const kind = mediaKindFromMime(file.mime);
        if (!kind || !file.url || seen.has(file.id)) continue;
        seen.add(file.id);
        items.push({
          id: newId(),
          kind,
          file,
          ...(message.content.trim() ? { prompt: message.content.trim().slice(0, 500) } : {}),
          conversationId: conversation.id,
          createdAt: message.createdAt,
        });
      }
    }
  }
  return items;
}

export function loadMediaLibrary(conversations: Conversation[]): {
  items: MediaLibraryItem[];
  initialized: boolean;
} {
  try {
    const raw = window.localStorage.getItem(MEDIA_LIBRARY_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (isRecord(parsed) && Array.isArray(parsed.items)) {
        return {
          items: parsed.items
            .map(sanitizeItem)
            .filter((item): item is MediaLibraryItem => Boolean(item)),
          initialized: true,
        };
      }
    }
  } catch {
    /* Fall through to seeding from conversations. */
  }
  return { items: collectMediaFromConversations(conversations), initialized: false };
}

export function saveMediaLibrary(items: MediaLibraryItem[]): void {
  try {
    window.localStorage.setItem(
      MEDIA_LIBRARY_KEY,
      JSON.stringify({ version: 1, items }),
    );
  } catch {
    /* Quota errors should not break the UI. */
  }
}

export function mediaFileExt(file: MediaFile): string {
  const fromMime = file.mime.split("/")[1]?.split(";")[0]?.trim();
  if (fromMime === "jpeg") return "jpg";
  if (fromMime === "quicktime") return "mov";
  if (fromMime && /^[a-z0-9.+-]+$/i.test(fromMime)) return fromMime;
  return "bin";
}

export function mediaFileDisplayName(file: MediaFile): string {
  return `Lume-${file.id.slice(0, 8)}.${mediaFileExt(file)}`;
}

export async function shareMediaFile(file: MediaFile): Promise<void> {
  if (typeof navigator === "undefined" || typeof navigator.share !== "function") {
    throw new Error("当前设备不支持系统分享。");
  }
  const response = await fetch(file.url);
  if (!response.ok) throw new Error("读取媒体文件失败。");
  const blob = await response.blob();
  const shareFile = new File([blob], mediaFileDisplayName(file), {
    type: file.mime || blob.type || "application/octet-stream",
  });
  const canShareFiles =
    typeof navigator.canShare === "function" ? navigator.canShare({ files: [shareFile] }) : false;
  if (canShareFiles) {
    await navigator.share({ files: [shareFile], title: mediaFileDisplayName(file) });
  } else {
    throw new Error("当前设备不支持分享媒体文件。");
  }
}
