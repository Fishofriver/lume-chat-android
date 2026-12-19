import {
  ensureAllKinds,
  loadUnifiedConversations,
  sanitizeActiveByKind,
  sanitizeConversation,
  saveUnifiedConversations,
  serializeConversation,
  type ActiveByKind,
} from "@/lib/client/conversations";
import type { Conversation } from "@/lib/types";

const DB_NAME = "lume-chat-db";
const DB_VERSION = 1;
const STORE_NAME = "kv";
const CONVERSATIONS_KEY = "conversations";

export type ConversationStorageSource = "indexeddb" | "localstorage";

export interface LoadedConversations {
  conversations: Conversation[];
  activeByKind: ActiveByKind;
  source: ConversationStorageSource;
  migratedFromLocalStorage: boolean;
}

interface StoredConversations {
  version: 2;
  conversations: Conversation[];
  activeByKind: ActiveByKind;
  savedAt: number;
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB is not available."));
      return;
    }
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch (error) {
      reject(error instanceof Error ? error : new Error("无法打开本地数据库。"));
      return;
    }
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("无法打开本地数据库。"));
    request.onblocked = () => reject(new Error("本地数据库被其他页面占用。"));
  });
}

async function idbGet(): Promise<unknown> {
  const database = await openDatabase();
  try {
    return await new Promise<unknown>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readonly");
      const request = transaction.objectStore(STORE_NAME).get(CONVERSATIONS_KEY);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error("读取本地数据库失败。"));
    });
  } finally {
    database.close();
  }
}

async function idbSet(value: StoredConversations): Promise<void> {
  const database = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readwrite");
      transaction.oncomplete = () => resolve();
      transaction.onerror = () =>
        reject(transaction.error ?? new Error("写入本地数据库失败。"));
      transaction.onabort = () =>
        reject(transaction.error ?? new Error("写入本地数据库被中断。"));
      transaction.objectStore(STORE_NAME).put(value, CONVERSATIONS_KEY);
    });
  } finally {
    database.close();
  }
}

function parseStored(value: unknown): {
  conversations: Conversation[];
  activeByKind: ActiveByKind;
} | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (!Array.isArray(record.conversations)) return null;
  const conversations: Conversation[] = [];
  const seen = new Set<string>();
  for (const raw of record.conversations) {
    const item = sanitizeConversation(raw, "chat");
    if (!item || seen.has(item.id)) continue;
    seen.add(item.id);
    conversations.push(item);
  }
  if (conversations.length === 0) return null;
  const preferred = sanitizeActiveByKind(record.activeByKind) as ActiveByKind;
  return ensureAllKinds(conversations, preferred);
}

function payload(conversations: Conversation[], activeByKind: ActiveByKind): StoredConversations {
  return {
    version: 2,
    conversations: conversations.map(serializeConversation),
    activeByKind,
    savedAt: Date.now(),
  };
}

/**
 * Loads conversations preferring IndexedDB. On first run (or after an update
 * from older builds) the existing localStorage conversations are imported into
 * IndexedDB; the old keys are left untouched as a harmless backup.
 */
export async function loadConversationsPersisted(): Promise<LoadedConversations> {
  let stored: unknown = null;
  let idbAvailable = typeof indexedDB !== "undefined";
  if (idbAvailable) {
    try {
      stored = await idbGet();
    } catch {
      idbAvailable = false;
    }
  }
  const fromIdb = stored ? parseStored(stored) : null;
  if (fromIdb) {
    return {
      ...fromIdb,
      source: "indexeddb",
      migratedFromLocalStorage: false,
    };
  }

  const local = loadUnifiedConversations();
  if (idbAvailable) {
    try {
      await idbSet(payload(local.conversations, local.activeByKind));
    } catch {
      /* Fall back to localStorage on every load until IndexedDB works. */
    }
  }
  return {
    conversations: local.conversations,
    activeByKind: local.activeByKind,
    source: "localstorage",
    migratedFromLocalStorage: true,
  };
}

/** Saves to IndexedDB first and falls back to localStorage if unavailable. */
export async function saveConversationsPersisted(
  conversations: Conversation[],
  activeByKind: ActiveByKind,
): Promise<ConversationStorageSource> {
  try {
    await idbSet(payload(conversations, activeByKind));
    return "indexeddb";
  } catch {
    saveUnifiedConversations(conversations, activeByKind);
    return "localstorage";
  }
}

/** Best-effort flush used on pagehide/visibility loss: keep both stores recent. */
export function flushConversationsPersisted(
  conversations: Conversation[],
  activeByKind: ActiveByKind,
): void {
  saveUnifiedConversations(conversations, activeByKind);
  if (typeof indexedDB !== "undefined") {
    void idbSet(payload(conversations, activeByKind)).catch(() => {
      /* localStorage mirror already written above. */
    });
  }
}
