import {
  CHAT_STORAGE_KEY,
  createConversation,
  newId,
  sanitizeMessage,
} from "@/lib/client/storage";
import { normalizeSkillIds } from "@/lib/client/skills";
import type {
  ChatMessage,
  Conversation,
  ConversationKind,
  MediaFile,
  MediaTurn,
  MediaTurnReference,
} from "@/lib/types";

export const UNIFIED_STORAGE_KEY = "lume.conversations.v1";
export const LEGACY_MEDIA_KEYS: Record<"image" | "video", string> = {
  image: "lume.media.image.v1",
  video: "lume.media.video.v1",
};

export type ActiveByKind = Record<ConversationKind, string>;

const KINDS: ConversationKind[] = ["chat", "image", "video"];

export function defaultConversationTitle(kind: ConversationKind): string {
  if (kind === "image") return "新的生图对话";
  if (kind === "video") return "新的生视频对话";
  return "新对话";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function sanitizeFile(value: unknown): MediaFile | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== "string" || typeof value.url !== "string") return null;
  return {
    id: value.id,
    url: value.url,
    mime: typeof value.mime === "string" ? value.mime : "",
    bytes: typeof value.bytes === "number" && Number.isFinite(value.bytes) ? value.bytes : 0,
  };
}

function sanitizeReference(value: unknown): MediaTurnReference | null {
  if (!isRecord(value) || typeof value.url !== "string" || !value.url) return null;
  return {
    ...(typeof value.id === "string" ? { id: value.id } : {}),
    url: value.url,
    ...(typeof value.fullUrl === "string" ? { fullUrl: value.fullUrl } : {}),
    ...(typeof value.name === "string" ? { name: value.name } : {}),
    ...(typeof value.label === "string" ? { label: value.label } : {}),
  };
}

export function sanitizeMediaTurn(value: unknown): MediaTurn | null {
  if (!isRecord(value)) return null;
  const role = value.role === "assistant" || value.role === "user" ? value.role : null;
  if (!role) return null;
  const createdAt =
    typeof value.createdAt === "number" && Number.isFinite(value.createdAt)
      ? value.createdAt
      : Date.now();
  const files = Array.isArray(value.files)
    ? value.files
        .map(sanitizeFile)
        .filter((file): file is MediaFile => Boolean(file))
    : [];
  const referenceImages = Array.isArray(value.referenceImages)
    ? value.referenceImages
        .map(sanitizeReference)
        .filter((item): item is MediaTurnReference => Boolean(item))
    : [];
  const text = typeof value.text === "string" ? value.text : "";
  const prompt = typeof value.prompt === "string" ? value.prompt : "";
  const error = typeof value.error === "string" ? value.error : "";
  if (!text && !prompt && !error && files.length === 0 && referenceImages.length === 0) {
    return null;
  }
  if (role === "assistant" && !text && !error && files.length === 0) return null;
  return {
    id: typeof value.id === "string" && value.id ? value.id : newId(),
    role,
    createdAt,
    ...(text ? { text } : {}),
    ...(prompt ? { prompt } : {}),
    ...(files.length > 0 ? { files } : {}),
    ...(typeof value.providerName === "string" && value.providerName
      ? { providerName: value.providerName }
      : {}),
    ...(typeof value.modelId === "string" && value.modelId ? { modelId: value.modelId } : {}),
    ...(error ? { error } : {}),
    ...(typeof value.note === "string" && value.note ? { note: value.note } : {}),
    ...(typeof value.refCount === "number" && Number.isFinite(value.refCount)
      ? { refCount: value.refCount }
      : {}),
    ...(referenceImages.length > 0 ? { referenceImages } : {}),
  };
}

function normalizeTags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const tags: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const tag = item.trim().replace(/\s+/g, " ").slice(0, 24);
    if (tag && !tags.includes(tag)) tags.push(tag);
    if (tags.length >= 20) break;
  }
  return tags;
}

export function sanitizeConversation(
  value: unknown,
  fallbackKind: ConversationKind,
): Conversation | null {
  if (!isRecord(value) || typeof value.id !== "string" || !value.id) return null;
  const kind: ConversationKind =
    value.kind === "chat" || value.kind === "image" || value.kind === "video"
      ? value.kind
      : fallbackKind;
  const now = Date.now();
  const title =
    typeof value.title === "string" && value.title.trim()
      ? value.title.trim().slice(0, 80)
      : defaultConversationTitle(kind);
  const messages =
    kind === "chat" && Array.isArray(value.messages)
      ? value.messages
          .map((item) => sanitizeMessage(item))
          .filter((item): item is ChatMessage => Boolean(item))
      : [];
  const turns = Array.isArray(value.turns)
    ? value.turns
        .map(sanitizeMediaTurn)
        .filter((item): item is MediaTurn => Boolean(item))
    : [];
  const createdAt =
    typeof value.createdAt === "number" && Number.isFinite(value.createdAt)
      ? value.createdAt
      : now;
  const updatedAt =
    typeof value.updatedAt === "number" && Number.isFinite(value.updatedAt)
      ? value.updatedAt
      : now;
  const summary =
    typeof value.summary === "string" && value.summary.trim()
      ? value.summary.trim().slice(0, 30000)
      : undefined;
  const compactedCount =
    typeof value.compactedCount === "number" && Number.isFinite(value.compactedCount)
      ? Math.min(messages.length, Math.max(0, Math.round(value.compactedCount)))
      : 0;
  const tags = normalizeTags(value.tags);
  const skillIds = normalizeSkillIds(value.skillIds);
  return {
    id: value.id,
    kind,
    title,
    createdAt,
    updatedAt,
    archived: value.archived === true,
    ...(value.pinned === true ? { pinned: true } : {}),
    ...(tags.length > 0 ? { tags } : {}),
    ...(skillIds.length > 0 ? { skillIds } : {}),
    ...(summary ? { summary } : {}),
    ...(compactedCount > 0 ? { compactedCount } : {}),
    messages,
    turns,
  };
}

function loadLegacyChat(): Conversation[] {
  try {
    const raw = window.localStorage.getItem(CHAT_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || !Array.isArray(parsed.conversations)) return [];
    return parsed.conversations
      .map((item) => sanitizeConversation(item, "chat"))
      .filter((item): item is Conversation => Boolean(item))
      .map((conversation) => ({
        ...conversation,
        kind: "chat" as const,
        messages: conversation.messages,
        turns: [],
      }));
  } catch {
    return [];
  }
}

function loadLegacyMedia(kind: "image" | "video"): Conversation[] {
  try {
    const raw = window.localStorage.getItem(LEGACY_MEDIA_KEYS[kind]);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return [];
    const list: unknown[] = [];
    if (Array.isArray(parsed.conversations)) list.push(...parsed.conversations);
    else if (Array.isArray(parsed.turns)) {
      list.push({
        id: newId(),
        kind,
        title: defaultConversationTitle(kind),
        createdAt: Date.now(),
        updatedAt: Date.now(),
        turns: parsed.turns,
      });
    }
    return list
      .map((item) => sanitizeConversation(item, kind))
      .filter((item): item is Conversation => Boolean(item))
      .map((conversation) => ({ ...conversation, kind }));
  } catch {
    return [];
  }
}

function ensureActive(
  conversations: Conversation[],
  preferred?: Partial<ActiveByKind>,
): { conversations: Conversation[]; activeByKind: ActiveByKind } {
  const result = [...conversations];
  const activeByKind = {} as ActiveByKind;
  for (const kind of KINDS) {
    let list = result.filter((conversation) => conversation.kind === kind);
    if (list.length === 0) {
      const fresh = createConversation(defaultConversationTitle(kind), kind);
      result.push(fresh);
      list = [fresh];
    }
    const preferredId = preferred?.[kind];
    const exists =
      typeof preferredId === "string" &&
      list.some((conversation) => conversation.id === preferredId);
    activeByKind[kind] = exists
      ? (preferredId as string)
      : list.reduce((latest, item) => (item.updatedAt > latest.updatedAt ? item : latest), list[0])
          .id;
  }
  return { conversations: result, activeByKind };
}

export function loadUnifiedConversations(): {
  conversations: Conversation[];
  activeByKind: ActiveByKind;
  migrated: boolean;
  savedAt: number;
  complete: boolean;
} {
  let conversations: Conversation[] = [];
  let preferred: Partial<ActiveByKind> = {};
  let migrated = false;
  let savedAt = 0;
  let complete = true;
  try {
    const raw = window.localStorage.getItem(UNIFIED_STORAGE_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      complete = false;
      if (isRecord(parsed) && (parsed.version === 1 || parsed.version == null) && Array.isArray(parsed.conversations)) {
        conversations = parsed.conversations
          .map((item) => sanitizeConversation(item, "chat"))
          .filter((item): item is Conversation => Boolean(item));
        complete = conversations.length > 0 && conversations.length === parsed.conversations.length &&
          new Set(conversations.map(c => c.id)).size === conversations.length &&
          conversations.every((c, index) => {
            const raw = (parsed.conversations as unknown[])[index];
            return isRecord(raw) && Array.isArray(raw.messages) && Array.isArray(raw.turns) &&
              raw.messages.length === c.messages.length && raw.turns.length === c.turns.length;
          });
        if (complete && conversations.length && typeof parsed.savedAt === "number" && Number.isSafeInteger(parsed.savedAt)) {
          savedAt = parsed.savedAt;
        }
        if (isRecord(parsed.activeByKind)) {
          for (const kind of KINDS) {
            const value = parsed.activeByKind[kind];
            if (typeof value === "string") preferred[kind] = value;
          }
        }
      }
    }
    if (conversations.length === 0) {
      migrated = true;
      conversations = [...loadLegacyChat(), ...loadLegacyMedia("image"), ...loadLegacyMedia("video")];
      try {
        const legacyChat = window.localStorage.getItem(CHAT_STORAGE_KEY);
        if (legacyChat) {
          const parsed: unknown = JSON.parse(legacyChat);
          if (isRecord(parsed) && typeof parsed.activeId === "string") {
            preferred.chat = parsed.activeId;
          }
        }
      } catch {
        /* ignore */
      }
    }
  } catch {
    complete = false;
    conversations = [];
  }
  const normalized = ensureActive(conversations, preferred);
  return { ...normalized, migrated, savedAt, complete };
}

export function sanitizeActiveByKind(value: unknown): Partial<ActiveByKind> {
  const result: Partial<ActiveByKind> = {};
  if (!isRecord(value)) return result;
  for (const kind of KINDS) {
    if (typeof value[kind] === "string") result[kind] = value[kind] as string;
  }
  return result;
}

export function serializeMediaTurn(turn: MediaTurn): MediaTurn {
  if (!turn.referenceImages) return turn;
  return {
    ...turn,
    referenceImages: turn.referenceImages.map(ref => ({
      ...ref,
      fullUrl: ref.fullUrl && !/^(data:|blob:)/i.test(ref.fullUrl) ? ref.fullUrl : undefined,
    })),
  };
}

export function serializeConversation(conversation: Conversation): Conversation {
  return {
    ...conversation,
    turns: conversation.kind === "chat" ? [] : conversation.turns.map(serializeMediaTurn),
  };
}

export function saveUnifiedConversations(
  conversations: Conversation[],
  activeByKind: ActiveByKind,
  savedAt = Date.now(),
): boolean {
  try {
    window.localStorage.setItem(UNIFIED_STORAGE_KEY, JSON.stringify({
      version: 1, savedAt, conversations: conversations.map(serializeConversation), activeByKind,
    }));
    return true;
  } catch {
    return false;
  }
}

export function createConversationOfKind(kind: ConversationKind): Conversation {
  return createConversation(defaultConversationTitle(kind), kind);
}

export function ensureAllKinds(
  conversations: Conversation[],
  activeByKind: ActiveByKind,
): { conversations: Conversation[]; activeByKind: ActiveByKind } {
  return ensureActive(conversations, activeByKind);
}
