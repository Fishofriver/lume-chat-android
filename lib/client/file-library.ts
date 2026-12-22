import type {
  ChatFile,
  Conversation,
  MediaLibraryItem,
} from "@/lib/types";

export const FILE_LIBRARY_STORAGE_KEY = "lume.file.library.v1";

export type FileLibraryKind = "image" | "video" | "document" | "audio" | "other";
export type FileLibrarySource = "chat" | "media" | "attachment";
export type FileLibrarySort = "newest" | "oldest" | "largest" | "name";

export interface FileLibraryItem {
  id: string;
  nativeId?: string;
  name: string;
  mime: string;
  bytes: number;
  url: string;
  source: FileLibrarySource;
  kind: FileLibraryKind;
  conversationId?: string;
  conversationTitle?: string;
  messageId?: string;
  prompt?: string;
  providerName?: string;
  modelId?: string;
  createdAt: number;
}

export interface FileLibraryFilter {
  query?: string;
  kind?: FileLibraryKind | "all";
  source?: FileLibrarySource | "all";
  sort?: FileLibrarySort;
}

export interface FileLibraryStats {
  count: number;
  bytes: number;
  byKind: Record<FileLibraryKind, { count: number; bytes: number }>;
}

const KINDS: FileLibraryKind[] = ["image", "video", "document", "audio", "other"];
const SOURCES: FileLibrarySource[] = ["chat", "media", "attachment"];
const SORTS: FileLibrarySort[] = ["newest", "oldest", "largest", "name"];
const NATIVE_ID = /^(img|vid|gen|up)-[A-Za-z0-9-]+\.[A-Za-z0-9]{1,8}$/;

const DOCUMENT_EXTENSIONS = new Set([
  "pdf",
  "doc",
  "docx",
  "xls",
  "xlsx",
  "ppt",
  "pptx",
  "md",
  "txt",
  "csv",
  "json",
  "rtf",
  "odt",
  "ods",
  "odp",
  "html",
  "htm",
  "xml",
  "log",
  "epub",
]);
const AUDIO_EXTENSIONS = new Set([
  "mp3",
  "wav",
  "m4a",
  "aac",
  "ogg",
  "flac",
  "opus",
  "amr",
  "wma",
]);
const IMAGE_EXTENSIONS = new Set([
  "png",
  "jpg",
  "jpeg",
  "webp",
  "gif",
  "bmp",
  "heic",
  "heif",
  "avif",
  "svg",
]);
const VIDEO_EXTENSIONS = new Set([
  "mp4",
  "webm",
  "mov",
  "m4v",
  "mkv",
  "avi",
  "3gp",
]);

export function fileExtension(name: string): string {
  const clean = name.split(/[?#]/)[0] ?? name;
  const index = clean.lastIndexOf(".");
  return index >= 0 ? clean.slice(index + 1).toLowerCase() : "";
}

export function fileLibraryKind(mime: string, name: string): FileLibraryKind {
  const type = (mime || "").toLowerCase();
  const extension = fileExtension(name);
  if (type.startsWith("image/") || IMAGE_EXTENSIONS.has(extension)) return "image";
  if (type.startsWith("video/") || VIDEO_EXTENSIONS.has(extension)) return "video";
  if (type.startsWith("audio/") || AUDIO_EXTENSIONS.has(extension)) return "audio";
  if (
    type.startsWith("text/") ||
    type.includes("pdf") ||
    type.includes("word") ||
    type.includes("sheet") ||
    type.includes("excel") ||
    type.includes("presentation") ||
    type.includes("powerpoint") ||
    type.includes("json") ||
    DOCUMENT_EXTENSIONS.has(extension)
  ) {
    return "document";
  }
  return "other";
}

function nativeIdFor(file: ChatFile): string | undefined {
  if (file.nativeId && NATIVE_ID.test(file.nativeId)) return file.nativeId;
  if (NATIVE_ID.test(file.id)) return file.id;
  return undefined;
}

function fromChatFile(
  file: ChatFile,
  source: FileLibrarySource,
  conversation: Conversation,
  messageId: string | undefined,
  createdAt: number,
  extra?: Partial<FileLibraryItem>,
): FileLibraryItem {
  const nativeId = nativeIdFor(file);
  const kind = fileLibraryKind(file.mime, file.name);
  return {
    id: nativeId ?? `${source}:${conversation.id}:${messageId ?? "turn"}:${file.id}`,
    nativeId,
    name: file.name || nativeId || "未命名文件",
    mime: file.mime,
    bytes: Number.isFinite(file.bytes) ? Math.max(0, file.bytes) : 0,
    url: file.url,
    source,
    kind,
    conversationId: conversation.id,
    conversationTitle: conversation.title,
    messageId,
    createdAt,
    ...extra,
  };
}

/** Convert a single chat file into a file-library entry (for previews etc). */
export function fileLibraryItemFromChatFile(
  file: ChatFile,
  options: {
    source?: FileLibrarySource;
    conversationTitle?: string;
    messageId?: string;
    createdAt?: number;
  } = {},
): FileLibraryItem {
  const nativeId = nativeIdFor(file);
  const name = file.name || nativeId || "未命名文件";
  return {
    id: nativeId ?? `${options.source ?? "chat"}:${options.messageId ?? "message"}:${file.id}`,
    nativeId,
    name,
    mime: file.mime,
    bytes: Number.isFinite(file.bytes) ? Math.max(0, file.bytes) : 0,
    url: file.url,
    source: options.source ?? "chat",
    kind: fileLibraryKind(file.mime, name),
    conversationTitle: options.conversationTitle,
    messageId: options.messageId,
    createdAt: options.createdAt ?? Date.now(),
  };
}

function clampString(value: unknown, max = 2000): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : undefined;
}

function sanitizeStoredItem(value: unknown): FileLibraryItem | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const id = clampString(raw.id, 400);
  const name = clampString(raw.name, 400);
  if (!id || !name) return null;
  const mime = clampString(raw.mime, 160) ?? "";
  const source = SOURCES.includes(raw.source as FileLibrarySource)
    ? (raw.source as FileLibrarySource)
    : "chat";
  const kind = KINDS.includes(raw.kind as FileLibraryKind)
    ? (raw.kind as FileLibraryKind)
    : fileLibraryKind(mime, name);
  const nativeId = clampString(raw.nativeId, 400);
  return {
    id,
    nativeId: nativeId && NATIVE_ID.test(nativeId) ? nativeId : undefined,
    name,
    mime,
    bytes: typeof raw.bytes === "number" && Number.isFinite(raw.bytes) ? Math.max(0, raw.bytes) : 0,
    url: clampString(raw.url, 4000) ?? "",
    source,
    kind,
    conversationId: clampString(raw.conversationId, 200),
    conversationTitle: clampString(raw.conversationTitle, 400),
    messageId: clampString(raw.messageId, 200),
    prompt: clampString(raw.prompt),
    providerName: clampString(raw.providerName, 200),
    modelId: clampString(raw.modelId, 200),
    createdAt:
      typeof raw.createdAt === "number" && Number.isFinite(raw.createdAt)
        ? raw.createdAt
        : 0,
  };
}

export function loadFileLibrary(): FileLibraryItem[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(FILE_LIBRARY_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    const list = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === "object" && Array.isArray((parsed as { items?: unknown }).items)
        ? (parsed as { items: unknown[] }).items
        : [];
    return list
      .map(sanitizeStoredItem)
      .filter((item): item is FileLibraryItem => item !== null);
  } catch {
    return [];
  }
}

export function saveFileLibrary(items: FileLibraryItem[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(FILE_LIBRARY_STORAGE_KEY, JSON.stringify(items));
  } catch {
    /* Storage quota errors should not break the app. */
  }
}

/**
 * Merge conversation files, the media library and the persisted index.
 * Derived entries win over stored ones so renames/moves inside conversations
 * and the media library stay authoritative.
 */
export function buildFileLibrary(
  conversations: Conversation[],
  mediaItems: MediaLibraryItem[],
  stored: FileLibraryItem[] = [],
): FileLibraryItem[] {
  const merged = new Map<string, FileLibraryItem>();
  const add = (item: FileLibraryItem) => {
    const existing = merged.get(item.id);
    if (!existing) {
      merged.set(item.id, item);
      return;
    }
    merged.set(item.id, {
      ...existing,
      ...item,
      prompt: item.prompt ?? existing.prompt,
      providerName: item.providerName ?? existing.providerName,
      modelId: item.modelId ?? existing.modelId,
      conversationId: item.conversationId ?? existing.conversationId,
      conversationTitle: item.conversationTitle ?? existing.conversationTitle,
      createdAt: Math.max(existing.createdAt || 0, item.createdAt || 0),
    });
  };

  for (const conversation of conversations) {
    for (const message of conversation.messages ?? []) {
      for (const file of message.files ?? []) {
        add(
          fromChatFile(
            file,
            "chat",
            conversation,
            message.id,
            message.createdAt,
          ),
        );
      }
      for (const file of message.attachments ?? []) {
        add(
          fromChatFile(
            file,
            "attachment",
            conversation,
            message.id,
            message.createdAt,
          ),
        );
      }
    }
    for (const turn of conversation.turns ?? []) {
      for (const file of turn.files ?? []) {
        const chatFile: ChatFile = {
          id: file.id,
          url: file.url,
          name: file.id,
          mime: file.mime,
          bytes: file.bytes,
          nativeId: file.id,
        };
        add(
          fromChatFile(
            chatFile,
            "chat",
            conversation,
            turn.id,
            turn.createdAt,
            {
              prompt: turn.prompt,
              providerName: turn.providerName,
              modelId: turn.modelId,
            },
          ),
        );
      }
    }
  }

  const conversationTitles = new Map(
    conversations.map((conversation) => [conversation.id, conversation.title]),
  );
  for (const media of mediaItems) {
    const file = media.file;
    const nativeId = file.id;
    const kind = media.kind;
    const item: FileLibraryItem = {
      id: nativeId,
      nativeId,
      name: file.id,
      mime: file.mime,
      bytes: Number.isFinite(file.bytes) ? Math.max(0, file.bytes) : 0,
      url: file.url,
      source: "media",
      kind,
      conversationId: media.conversationId,
      conversationTitle: media.conversationId
        ? conversationTitles.get(media.conversationId)
        : undefined,
      messageId: undefined,
      prompt: media.prompt ?? media.note,
      providerName: media.providerName,
      modelId: media.modelId,
      createdAt: media.createdAt,
    };
    const existing = merged.get(nativeId);
    if (existing) {
      // Keep the conversation association but enrich it with media metadata.
      merged.set(nativeId, {
        ...existing,
        prompt: existing.prompt ?? item.prompt,
        providerName: existing.providerName ?? item.providerName,
        modelId: existing.modelId ?? item.modelId,
        createdAt: Math.max(existing.createdAt || 0, item.createdAt || 0),
      });
    } else {
      merged.set(nativeId, item);
    }
  }

  for (const item of stored) {
    if (merged.has(item.id)) continue;
    if (item.source === "media" || item.source === "chat" || item.source === "attachment") {
      merged.set(item.id, item);
    }
  }

  return Array.from(merged.values()).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

export function filterFileLibrary(
  items: FileLibraryItem[],
  filter: FileLibraryFilter = {},
): FileLibraryItem[] {
  const query = (filter.query ?? "").trim().toLowerCase();
  const kind = filter.kind ?? "all";
  const source = filter.source ?? "all";
  const sort = SORTS.includes(filter.sort as FileLibrarySort)
    ? (filter.sort as FileLibrarySort)
    : "newest";
  const filtered = items.filter((item) => {
    if (kind !== "all" && item.kind !== kind) return false;
    if (source !== "all" && item.source !== source) return false;
    if (!query) return true;
    return [item.name, item.mime, item.prompt ?? "", item.conversationTitle ?? "", item.providerName ?? "", item.modelId ?? ""]
      .join("\n")
      .toLowerCase()
      .includes(query);
  });
  return filtered.sort((a, b) => {
    if (sort === "oldest") return (a.createdAt || 0) - (b.createdAt || 0);
    if (sort === "largest") return (b.bytes || 0) - (a.bytes || 0);
    if (sort === "name") return a.name.localeCompare(b.name, "zh-CN");
    return (b.createdAt || 0) - (a.createdAt || 0);
  });
}

export function fileLibraryStats(items: FileLibraryItem[]): FileLibraryStats {
  const byKind = Object.fromEntries(
    KINDS.map((kind) => [kind, { count: 0, bytes: 0 }]),
  ) as FileLibraryStats["byKind"];
  let count = 0;
  let bytes = 0;
  for (const item of items) {
    count += 1;
    bytes += item.bytes || 0;
    byKind[item.kind].count += 1;
    byKind[item.kind].bytes += item.bytes || 0;
  }
  return { count, bytes, byKind };
}

export function upsertFileLibraryItems(
  stored: FileLibraryItem[],
  items: FileLibraryItem[],
): FileLibraryItem[] {
  const map = new Map(stored.map((item) => [item.id, item]));
  for (const item of items) map.set(item.id, item);
  return Array.from(map.values());
}

export function removeFileLibraryItem(
  stored: FileLibraryItem[],
  id: string,
): FileLibraryItem[] {
  return stored.filter((item) => item.id !== id);
}

export function isFileLibraryKind(value: string | null): value is FileLibraryKind | "all" {
  return value === "all" || KINDS.includes(value as FileLibraryKind);
}

export function isFileLibrarySource(
  value: string | null,
): value is FileLibrarySource | "all" {
  return value === "all" || SOURCES.includes(value as FileLibrarySource);
}

export function isFileLibrarySort(value: string | null): value is FileLibrarySort {
  return SORTS.includes(value as FileLibrarySort);
}

// Message objects are immutable. Text-only deltas inherit their file identity.
const fileIdentity = new WeakMap<Conversation, object>();
export function inheritFileIdentity(before: Conversation, after: Conversation) {
  let identity = fileIdentity.get(before);
  if (!identity) { identity = {}; fileIdentity.set(before, identity); }
  fileIdentity.set(after, identity);
}

export function fileInputsChanged(before: Conversation[], after: Conversation[]): boolean {
  if (before.length !== after.length) return true;
  return after.some((current, index) => {
    const prior = before[index];
    if (prior === current) return false;
    if (current.id !== prior.id || current.title !== prior.title) return true;
    const identity = fileIdentity.get(current);
    if (identity && identity === fileIdentity.get(prior)) return false;
    if (current.turns !== prior.turns) return true;
    if (current.messages === prior.messages) return false;
    const previous = prior.messages.filter(m => m.files?.length || m.attachments?.length);
    const next = current.messages.filter(m => m.files?.length || m.attachments?.length);
    return previous.length !== next.length || next.some((m, i) => {
      const old = previous[i];
      return old.id !== m.id || old.files !== m.files || old.attachments !== m.attachments || old.createdAt !== m.createdAt;
    });
  });
}
