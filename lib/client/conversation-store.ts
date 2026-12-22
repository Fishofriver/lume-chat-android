import {
  ensureAllKinds, loadUnifiedConversations, sanitizeActiveByKind, sanitizeConversation,
  saveUnifiedConversations, serializeMediaTurn, type ActiveByKind,
} from "@/lib/client/conversations";
import type { Conversation } from "@/lib/types";

const stores = ["kv", "metadata", "messages", "turns"];
const indexKey = "conversationIndex";
type Snapshot = { conversations: Conversation[]; activeByKind: ActiveByKind };
type Index = { version: 3; ids: string[]; activeByKind: ActiveByKind; savedAt: number };
type Metadata = Omit<Conversation, "messages" | "turns"> & { messages: number; turns: number };
export type ConversationStorageSource = "indexeddb" | "localstorage";
export interface LoadedConversations extends Snapshot {
  source: ConversationStorageSource;
  migratedFromLocalStorage: boolean;
  warning?: string;
}
export type SaveResult = ConversationStorageSource | "failed";
let connection: Promise<IDBDatabase> | undefined;
let committed: Snapshot | undefined;
let lastTime = 0;
let pending = Promise.resolve();
let unavailableAtLoad = false;
let initialFallback: Snapshot | undefined;
let mirroredAt = 0;

function openDatabase(): Promise<IDBDatabase> {
  if (connection) return connection;
  const opened = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("lume-chat-db", 2);
    let blocked = false;
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const name of stores) if (!db.objectStoreNames.contains(name)) db.createObjectStore(name);
    };
    request.onblocked = () => { blocked = true; reject(new Error("Database blocked")); };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      if (blocked) { db.close(); return; }
      db.onversionchange = db.onclose = () => {
        db.close();
        if (connection === opened) { connection = undefined; committed = undefined; }
      };
      resolve(db);
    };
  });
  connection = opened;
  void opened.catch(() => { if (connection === opened) connection = undefined; });
  return opened;
}

function read<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function decode(rows: unknown[], active: unknown): Snapshot | null {
  const conversations: Conversation[] = [];
  const ids = new Set<string>();
  for (const raw of rows) {
    const item = sanitizeConversation(raw, "chat");
    if (!item || ids.has(item.id)) return null;
    ids.add(item.id);
    conversations.push(item);
  }
  return conversations.length ? ensureAllKinds(conversations, sanitizeActiveByKind(active) as ActiveByKind) : null;
}

// Use position within a conversation so branches can safely share message IDs.
function range(id: string) {
  return IDBKeyRange.bound([id, 0], [id, Number.MAX_SAFE_INTEGER]);
}

async function readSnapshot(db: IDBDatabase) {
  const tx = db.transaction(stores, "readonly");
  const kv = tx.objectStore("kv");
  const index: Index | undefined = await read(kv.get(indexKey));
  if (index?.version === 3 && Array.isArray(index.ids) &&
      index.ids.every(id => typeof id === "string" && id.length > 0) && Number.isSafeInteger(index.savedAt)) {
    const rows = await Promise.all(index.ids.map(async id => {
      const [meta, messages, turns] = await Promise.all([
        read<Metadata>(tx.objectStore("metadata").get(id)),
        read(tx.objectStore("messages").getAll(range(id))),
        read(tx.objectStore("turns").getAll(range(id))),
      ]);
      if (meta?.id !== id || messages.length !== meta.messages || turns.length !== meta.turns) return null;
      return { ...meta, messages, turns };
    }));
    const snapshot = decode(rows, index.activeByKind);
    if (snapshot) return { snapshot, savedAt: index.savedAt, current: true };
  }
  // The v1 database's single v2 payload stays available for recovery.
  const legacy = await read(kv.get("conversations"));
  if (legacy?.version === 2 && Array.isArray(legacy.conversations)) {
    const snapshot = decode(legacy.conversations, legacy.activeByKind);
    if (snapshot) return { snapshot, savedAt: Number.isSafeInteger(legacy.savedAt) ? legacy.savedAt : 0, current: false };
  }
  if (index || legacy) throw new Error("Incomplete conversation snapshot");
  return null;
}

function write(db: IDBDatabase, next: Snapshot, savedAt: number, previous?: Snapshot): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, "readwrite");
    tx.onabort = () => reject(tx.error ?? new Error("Conversation write aborted"));
    tx.oncomplete = () => resolve();
    try {
      const old = new Map(previous?.conversations.map(c => [c.id, c]));
      const metadata = tx.objectStore("metadata");
      if (!previous) {
        for (const store of stores.slice(1)) tx.objectStore(store).clear();
      }
      for (const conversation of next.conversations) {
        const { id } = conversation;
        const before = old.get(id);
        old.delete(id);
        if (conversation === before) continue;
        const { messages, turns, ...meta } = conversation;
        metadata.put({ ...meta, messages: messages.length, turns: turns.length }, id);
        for (const name of ["messages", "turns"] as const) {
          const items = conversation[name];
          const prior = before?.[name] ?? [];
          if (items === prior) continue;
          const store = tx.objectStore(name);
          for (let i = 0; i < items.length; i++) {
            if (items[i] === prior[i]) continue;
            const value = name === "turns" ? serializeMediaTurn(turns[i]) : messages[i];
            store.put(value, [id, i]);
          }
          if (items.length < prior.length) store.delete(IDBKeyRange.bound([id, items.length], [id, prior.length - 1]));
          if (!previous) {
            const count = store.count(range(id));
            count.onsuccess = () => { if (count.result !== items.length) tx.abort(); };
          }
        }
      }
      for (const id of old.keys()) {
        metadata.delete(id);
        for (const name of ["messages", "turns"]) tx.objectStore(name).delete(range(id));
      }
      const index: Index = { version: 3, ids: next.conversations.map(c => c.id), activeByKind: next.activeByKind, savedAt };
      tx.objectStore("kv").put(index, indexKey);
    } catch (error) {
      tx.abort();
      reject(error);
    }
  });
}

function timestamp() { return lastTime = Math.max(Date.now(), lastTime + 1); }

export async function loadConversationsPersisted(): Promise<LoadedConversations> {
  await pending;
  const local = loadUnifiedConversations();
  initialFallback = undefined;
  let stored: Awaited<ReturnType<typeof readSnapshot>> = null;
  committed = undefined;
  unavailableAtLoad = false;
  try { stored = await readSnapshot(await openDatabase()); }
  catch { unavailableAtLoad = true; }
  lastTime = Math.max(lastTime, local.savedAt, stored?.savedAt ?? 0);
  const useLocal = !stored || (local.complete && local.savedAt > stored.savedAt);
  const snapshot = !useLocal && stored ? stored.snapshot : {
    conversations: local.conversations, activeByKind: local.activeByKind,
  };
  const result: LoadedConversations = {
    ...snapshot, source: useLocal ? "localstorage" : "indexeddb", migratedFromLocalStorage: false,
  };
  if (unavailableAtLoad || (!stored && !local.complete)) {
    unavailableAtLoad = true;
    initialFallback = snapshot;
    result.warning = "本地数据库暂不可用，已尝试读取备用记录。请重启应用后核对历史。";
  } else if (stored?.current && !useLocal) {
    committed = snapshot;
  } else {
    try {
      await write(await openDatabase(), snapshot, timestamp());
      committed = snapshot;
      result.migratedFromLocalStorage = useLocal;
    } catch {
      result.warning = "会话迁移未完成，原记录已保留。请检查设备存储空间。";
    }
  }
  return result;
}

function unchanged(next: Snapshot) {
  return committed?.conversations === next.conversations && committed.activeByKind === next.activeByKind;
}

function enqueue(next: Snapshot, flush: boolean): Promise<SaveResult> {
  // Never promote a stale or empty startup fallback just because the page was opened.
  if (initialFallback?.conversations === next.conversations && initialFallback.activeByKind === next.activeByKind) {
    return Promise.resolve("localstorage");
  }
  const savedAt = timestamp();
  function mirror() {
    if (savedAt <= mirroredAt) return true;
    if (!saveUnifiedConversations(next.conversations, next.activeByKind, savedAt)) return false;
    mirroredAt = savedAt;
    return true;
  }
  // A hidden WebView may be suspended before its last asynchronous write.
  const mirrored = flush && !unchanged(next) && mirror();
  const operation = pending.then(async (): Promise<SaveResult> => {
    if (unchanged(next)) return "indexeddb";
    try {
      if (unavailableAtLoad) throw new Error("Database was unavailable during startup");
      await write(await openDatabase(), next, savedAt, committed);
      committed = next;
      return "indexeddb";
    } catch {
      return mirrored || mirror() ? "localstorage" : "failed";
    }
  });
  pending = operation.then(() => undefined);
  return operation;
}

export function saveConversationsPersisted(conversations: Conversation[], activeByKind: ActiveByKind) {
  return enqueue({ conversations, activeByKind }, false);
}

export function flushConversationsPersisted(conversations: Conversation[], activeByKind: ActiveByKind) {
  return enqueue({ conversations, activeByKind }, true);
}
