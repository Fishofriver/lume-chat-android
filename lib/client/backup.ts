import { Capacitor } from "@capacitor/core";

import { APP_VERSION } from "@/lib/client/app-info";
import {
  ensureAllKinds,
  sanitizeActiveByKind,
  sanitizeConversation,
  serializeConversation,
  type ActiveByKind,
} from "@/lib/client/conversations";
import { LumeFiles } from "@/lib/client/files";
import { sanitizeSkill } from "@/lib/client/skills";
import { sanitizeSettings } from "@/lib/client/storage";
import type { Conversation, Settings, Skill } from "@/lib/types";

export const BACKUP_FORMAT = "lume-chat-backup";
export const BACKUP_VERSION = 1;

export interface LumeBackup {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  exportedAt: string;
  appVersion: string;
  conversations: Conversation[];
  activeByKind: ActiveByKind;
  settings: Settings;
  skills: Skill[];
}

export interface ParsedBackup {
  backup: LumeBackup;
  conversations: Conversation[];
  activeByKind: ActiveByKind;
  settings: Settings;
  skills: Skill[];
  migratedReasoningEffort: boolean;
}

export interface BackupExportInput {
  conversations: Conversation[];
  activeByKind: ActiveByKind;
  settings: Settings;
  skills: Skill[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function buildBackup(input: BackupExportInput): LumeBackup {
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    appVersion: APP_VERSION,
    conversations: input.conversations.map(serializeConversation),
    activeByKind: { ...input.activeByKind },
    // Settings never contain provider API keys (those live in Keystore); the
    // sanitizer also drops any unknown fields before they reach the file.
    settings: sanitizeSettings(input.settings),
    skills: input.skills.map((skill) => ({ ...skill, keywords: [...skill.keywords] })),
  };
}

export function serializeBackup(backup: LumeBackup): string {
  return JSON.stringify(backup, null, 2);
}

export function parseBackup(text: string): ParsedBackup {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("备份文件不是有效的 JSON。");
  }
  if (!isRecord(parsed) || parsed.format !== BACKUP_FORMAT) {
    throw new Error("这不是 Lume 的备份文件。");
  }
  if (parsed.version !== BACKUP_VERSION) {
    throw new Error("备份文件版本不受支持。");
  }
  if (!Array.isArray(parsed.conversations)) {
    throw new Error("备份文件缺少会话数据。");
  }
  const seen = new Set<string>();
  const conversations: Conversation[] = [];
  for (const raw of parsed.conversations) {
    const item = sanitizeConversation(raw, "chat");
    if (!item || seen.has(item.id)) continue;
    seen.add(item.id);
    conversations.push(item);
  }
  if (conversations.length === 0) {
    throw new Error("备份文件里没有可恢复的会话。");
  }
  const preferred = sanitizeActiveByKind(parsed.activeByKind);
  const normalized = ensureAllKinds(conversations, preferred as ActiveByKind);
  const skills: Skill[] = Array.isArray(parsed.skills)
    ? parsed.skills
        .map((item) => sanitizeSkill(item))
        .filter((item): item is Skill => Boolean(item))
    : [];
  let migratedReasoningEffort = false;
  const settings = sanitizeSettings(parsed.settings, () => { migratedReasoningEffort = true; });
  const backup: LumeBackup = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: typeof parsed.exportedAt === "string" ? parsed.exportedAt : "",
    appVersion: typeof parsed.appVersion === "string" ? parsed.appVersion : "",
    conversations,
    activeByKind: normalized.activeByKind,
    settings,
    skills,
  };
  return {
    backup,
    conversations: normalized.conversations,
    activeByKind: normalized.activeByKind,
    settings,
    skills,
    migratedReasoningEffort,
  };
}

function toBase64Utf8(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

function fromBase64Utf8(base64: string): string {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return new TextDecoder().decode(bytes);
}

function backupFileName(): string {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, "0");
  return `lume-backup-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}.json`;
}

export async function saveBackupFile(backup: LumeBackup): Promise<string> {
  const fileName = backupFileName();
  const text = serializeBackup(backup);
  if (Capacitor.isNativePlatform()) {
    await LumeFiles.saveBase64ToDownloads({
      base64: toBase64Utf8(text),
      displayName: fileName,
      mime: "application/json",
    });
    return fileName;
  }
  const blob = new Blob([text], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
  return fileName;
}

function pickFileInBrowser(): Promise<{ name: string; text: string } | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json,application/json";
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) {
        resolve(null);
        return;
      }
      void file
        .text()
        .then((text) => resolve({ name: file.name, text }))
        .catch(() => reject(new Error("读取备份文件失败。")));
    };
    input.oncancel = () => resolve(null);
    input.click();
  });
}

export async function pickBackupFile(): Promise<{ name: string; text: string } | null> {
  if (!Capacitor.isNativePlatform()) return pickFileInBrowser();
  const picked = await LumeFiles.pickFiles({ maxCount: 1 });
  const file = picked.files?.[0];
  if (!file) return null;
  const result = await LumeFiles.readAttachmentBase64({ id: file.id });
  if (!result.base64) throw new Error("备份文件为空。");
  return { name: file.name, text: fromBase64Utf8(result.base64) };
}
