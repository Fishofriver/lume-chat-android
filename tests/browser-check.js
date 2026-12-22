import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { createElement } from 'react';
import { estimateConversationTokens } from '@/lib/client/context';
import { estimateMessageHeight } from '@/lib/client/virtual-list';
import { createDeltaBuffer } from "@/lib/client/generation";
import { saveUnifiedConversations, UNIFIED_STORAGE_KEY } from "@/lib/client/conversations";
import { buildFileLibrary, saveFileLibrary, inheritFileIdentity, fileInputsChanged } from '@/lib/client/file-library';
import { loadConversationsPersisted, saveConversationsPersisted } from '@/lib/client/conversation-store';

function check(ok, message) { if (!ok) throw Error(message); }
function read(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function migrationCheck() {
  const open = indexedDB.open('lume-chat-db', 1);
  open.onupgradeneeded = () => open.result.createObjectStore('kv');
  const legacy = await read(open);
  const old = { id: 'old', kind: 'chat', title: 'D3', messages: [
    { id: 'first', role: 'assistant', status: 'streaming', content: 'partial', createdAt: 1 },
  ], turns: [], createdAt: 1, updatedAt: 1 };
  const media = { ...old, id: 'image', kind: 'image', messages: [], turns: [
    { id: 'img', role: 'user', prompt: 'sample', createdAt: 1 },
  ] };
  const initial = { version: 2, conversations: [old, media], activeByKind: { chat: 'old' }, savedAt: 2 };
  await read(legacy.transaction('kv', 'readwrite').objectStore('kv').put(initial, 'conversations'));
  legacy.close();
  saveUnifiedConversations([{ ...old, title: 'stale' }], initial.activeByKind, 1);
  const original = IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put = function (...args) {
    if (this.name === 'messages') throw Error('Simulated interruption');
    return original.apply(this, args);
  };
  const aborted = await loadConversationsPersisted();
  check(aborted.warning && aborted.conversations[0].title === 'D3', 'Legacy recovery failed');
  IDBObjectStore.prototype.put = original;
  const db = await read(indexedDB.open('lume-chat-db'));
  const get = key => read(db.transaction('kv').objectStore('kv').get(key));
  check(!await get('conversationIndex') && (await get('conversations')).version === 2, 'Partial migration committed');
  const migrated = await loadConversationsPersisted();
  check(!migrated.warning && (await get('conversationIndex')).version === 3, 'Migration failed');
  const { conversations, activeByKind } = await loadConversationsPersisted();
  check(conversations[0].messages[0].status === 'stopped' && conversations[1].turns[0].prompt === 'sample', 'History lost');
  const newer = [{ ...conversations[0], title: 'newer' }, ...conversations.slice(1)];
  IDBObjectStore.prototype.put = () => { throw Error('Write failed'); };
  check(await saveConversationsPersisted(newer, activeByKind) === 'localstorage', 'Fallback failed');
  const setItem = Storage.prototype.setItem;
  Storage.prototype.setItem = () => { throw Error('Quota exceeded'); };
  check(await saveConversationsPersisted(conversations.slice(1), activeByKind) === 'failed', 'Both writes failed silently');
  Storage.prototype.setItem = setItem;
  IDBObjectStore.prototype.put = original;
  const recovered = await loadConversationsPersisted();
  check(recovered.conversations[0].title === 'newer', 'Stale IndexedDB took precedence');
  const broken = JSON.parse(localStorage.getItem(UNIFIED_STORAGE_KEY));
  broken.savedAt += 10000;
  broken.conversations[0].messages.push(null);
  broken.conversations[0].title = 'corrupt';
  localStorage.setItem(UNIFIED_STORAGE_KEY, JSON.stringify(broken));
  check((await loadConversationsPersisted()).conversations[0].title === 'newer', 'Corrupt backup took precedence');
  const branch = { ...newer[0], id: 'branch' };
  await saveConversationsPersisted([...newer, branch], activeByKind);
  const changes = [];
  IDBObjectStore.prototype.put = function (value, key) {
    changes.push([this.name, key]);
    return original.call(this, value, key);
  };
  const edited = { ...branch, messages: [{ ...branch.messages[0], content: 'changed' }] };
  await saveConversationsPersisted([...newer, edited], activeByKind);
  IDBObjectStore.prototype.put = original;
  check(changes.length === 3 && changes.some(([name, key]) => name === 'messages' && key[0] === 'branch'), 'Unrelated records rewritten');
  const loaded = await loadConversationsPersisted();
  check(loaded.conversations[0].messages[0].content === 'partial' && loaded.conversations.at(-1).messages[0].content === 'changed', 'Branch collision');
  await saveConversationsPersisted(newer, activeByKind);
  check(!await read(db.transaction('messages').objectStore('messages').get(['branch', 0])), 'Orphaned message');
  // A stale fallback must not get a fresh timestamp when the database cannot open.
  const previousLocal = localStorage.getItem(UNIFIED_STORAGE_KEY);
  const transaction = IDBDatabase.prototype.transaction;
  IDBDatabase.prototype.transaction = () => { throw Error('Read unavailable'); };
  const blocked = await loadConversationsPersisted();
  check(blocked.warning, 'Read failure hidden');
  await saveConversationsPersisted(blocked.conversations, blocked.activeByKind);
  IDBDatabase.prototype.transaction = transaction;
  check(localStorage.getItem(UNIFIED_STORAGE_KEY) === previousLocal, 'Old fallback was promoted');
  db.close();
}

async function run() {
  await migrationCheck();
  const { conversations, activeByKind } = await loadConversationsPersisted();
  const results = [];
  for (const size of [100, 500, 1000]) {
    const root = createRoot(document.body.appendChild(document.createElement('div')));
    const chat = conversations.find(c => c.kind === 'chat');
    const history = Array.from({ length: size }, (_, i) => ({ id: String(i), role: 'user', status: 'done', createdAt: 1, content: 'Sample text 文字 '.repeat(20) }));
    let last = { id: 'tail', role: 'assistant', content: '', reasoning: '', status: 'streaming', createdAt: 2 };
    let renders = 0, builds = 0, writes = 0;
    let list = conversations.map(c => c === chat ? { ...chat, messages: [...history, last] } : c);
    await saveConversationsPersisted(list, activeByKind);
    function Probe({ current }) {
      renders++;
      const total = estimateConversationTokens(current);
      for (const message of current.messages) estimateMessageHeight(message);
      return String(total);
    }
    function update(content, reasoning) {
      last = { ...last, content: last.content + content, reasoning: last.reasoning + reasoning };
      const current = { ...chat, messages: [...history, last] };
      const previous = list;
      if (!__BASELINE__) inheritFileIdentity(list.find(c => c.id === chat.id), current);
      list = list.map(c => c.id === chat.id ? current : c);
      flushSync(() => root.render(createElement(Probe, { current })));
      if (!__BASELINE__ && !fileInputsChanged(previous, list)) return;
      builds++;
      saveFileLibrary(buildFileLibrary(list, []));
      writes++;
    }
    update('', '');
    renders = builds = writes = 0;
    // D3 dispatches each reasoning delta and one text update per 60 ms window.
    const buffer = __BASELINE__ ? { append: update, flush() {} } : createDeltaBuffer(update);
    const start = performance.now();
    for (let batch = 0; batch < 20; batch++) {
      for (let i = 0; i < 6; i++) buffer.append('', 'r');
      buffer.append('abcdef', '');
      buffer.flush();
    }
    const ms = +(performance.now() - start).toFixed(2);
    check(last.content.length === 120 && last.reasoning.length === 120, 'Lost text');
    check(__BASELINE__ ? renders === 140 && builds === 140 && writes === 140 : renders === 20 && !builds && !writes, 'Unexpected render or file-index work');
    results.push({ size, renders, builds, writes, ms });
    root.unmount();
  }
  return results;
}
run().catch(e => ({ error: e.message })).then(data => fetch('/result', { method: 'POST', body: JSON.stringify(data) }));
