import { Capacitor } from "@capacitor/core";

import { LumeFiles } from "@/lib/client/files";

export type AuditKind = "permission" | "directory" | "plugin" | "update" | "settings" | "backup" | "privacy";
export type AuditOutcome = "allowed" | "denied" | "info" | "error";

export interface AuditEntry {
  id: string;
  at: number;
  kind: AuditKind;
  action: string;
  detail?: string;
  outcome: AuditOutcome;
}

export const AUDIT_STORAGE_KEY = "lume.audit.v1";
const MAX_AUDIT_ENTRIES = 200;

function makeId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `audit-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function loadAuditLog(): AuditEntry[] {
  try {
    const raw = window.localStorage.getItem(AUDIT_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
      .map((item) => ({
        id: typeof item.id === "string" ? item.id : makeId(),
        at: typeof item.at === "number" && Number.isFinite(item.at) ? item.at : Date.now(),
        kind: (typeof item.kind === "string" ? item.kind : "settings") as AuditKind,
        action: typeof item.action === "string" ? item.action.slice(0, 120) : "",
        detail: typeof item.detail === "string" ? item.detail.slice(0, 400) : undefined,
        outcome: (typeof item.outcome === "string" ? item.outcome : "info") as AuditOutcome,
      }))
      .filter((item) => item.action);
  } catch {
    return [];
  }
}

function saveAuditLog(entries: AuditEntry[]): void {
  try {
    window.localStorage.setItem(AUDIT_STORAGE_KEY, JSON.stringify(entries.slice(0, MAX_AUDIT_ENTRIES)));
  } catch {
    /* The audit log is best-effort. */
  }
}

export function logAudit(
  kind: AuditKind,
  action: string,
  outcome: AuditOutcome = "info",
  detail?: string,
): AuditEntry | null {
  const trimmed = action.trim();
  if (!trimmed) return null;
  const entry: AuditEntry = {
    id: makeId(),
    at: Date.now(),
    kind,
    action: trimmed.slice(0, 120),
    outcome,
    detail: detail?.trim() ? detail.trim().slice(0, 400) : undefined,
  };
  saveAuditLog([entry, ...loadAuditLog()]);
  return entry;
}

export function clearAuditLog(): void {
  try {
    window.localStorage.removeItem(AUDIT_STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

function formatTime(at: number): string {
  try {
    return new Date(at).toLocaleString();
  } catch {
    return String(at);
  }
}

export function buildAuditReport(entries: AuditEntry[] = loadAuditLog()): string {
  const lines = [
    "Lume 权限与操作审计日志",
    `导出时间：${formatTime(Date.now())}`,
    `记录数：${entries.length}`,
    "",
  ];
  for (const entry of entries) {
    lines.push(
      `[${formatTime(entry.at)}] ${entry.kind}/${entry.outcome} ${entry.action}${entry.detail ? ` — ${entry.detail}` : ""}`,
    );
  }
  return `${lines.join("\n")}\n`;
}

export function textToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...Array.from(bytes.subarray(i, i + chunk)));
  }
  return btoa(binary);
}

export async function exportAuditLog(): Promise<{ fileName: string; entries: number }> {
  if (!Capacitor.isNativePlatform()) {
    throw new Error("导出审计日志需要在 Lume App 中进行。");
  }
  const entries = loadAuditLog();
  const stamp = new Date()
    .toISOString()
    .replace(/[-:T]/g, "")
    .slice(0, 14);
  const fileName = `lume-audit-${stamp}.txt`;
  await LumeFiles.saveBase64ToDownloads({
    base64: textToBase64(buildAuditReport(entries)),
    displayName: fileName,
    mime: "text/plain",
  });
  return { fileName, entries: entries.length };
}

export const AUDIT_KIND_LABELS: Record<AuditKind, string> = {
  permission: "工具权限",
  directory: "目录授权",
  plugin: "插件",
  update: "更新",
  settings: "设置",
  backup: "备份",
  privacy: "隐私",
};
