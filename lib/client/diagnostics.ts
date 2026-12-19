import { Capacitor } from "@capacitor/core";

import { APP_VERSION } from "@/lib/client/app-info";
import { LumeFiles } from "@/lib/client/files";

export type DiagnosticLevel = "info" | "warn" | "error";

export interface DiagnosticEntry {
  at: number;
  level: DiagnosticLevel;
  scope: string;
  message: string;
  detail?: string;
}

const STORAGE_KEY = "lume.diagnostics.v1";
const MAX_ENTRIES = 200;
const MAX_MESSAGE = 300;
const MAX_DETAIL = 1500;

function redact(input: string): string {
  let text = input;
  text = text.replace(/(Authorization\s*[:=]\s*)(Bearer\s+)?[^\s"',}]+/gi, "$1$2[redacted]");
  text = text.replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, "$1[redacted]");
  text = text.replace(
    /((?:api[_-]?key|token|secret|password|authorization)\s*[:=]\s*["']?)[^"'\s,&}]+/gi,
    "$1[redacted]",
  );
  text = text.replace(/([?&](?:key|api_key|token|access_token)=)[^&\s"'#]+/gi, "$1[redacted]");
  text = text.replace(
    /\b(?:sk|ak|xai|gsk|pplx|hf|ghp|gho|github_pat|AIza)[-_A-Za-z0-9.]{8,}\b/g,
    "[redacted-key]",
  );
  text = text.replace(/data:[a-z0-9.+-]+\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+/gi, "[data-url]");
  text = text.replace(/[A-Za-z0-9+/]{160,}={0,2}/g, "[base64]");
  return text;
}

function clip(value: unknown, limit: number): string {
  const text = typeof value === "string" ? value : String(value ?? "");
  const clean = redact(text).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, " ");
  return clean.length > limit ? `${clean.slice(0, limit)}…` : clean;
}

function readRaw(): DiagnosticEntry[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (entry): entry is DiagnosticEntry =>
        Boolean(entry) &&
        typeof entry === "object" &&
        typeof (entry as DiagnosticEntry).at === "number" &&
        typeof (entry as DiagnosticEntry).message === "string",
    );
  } catch {
    return [];
  }
}

function write(entries: DiagnosticEntry[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  } catch {
    /* Diagnostics must never break the app. */
  }
}

export function logDiagnostic(
  level: DiagnosticLevel,
  scope: string,
  message: string,
  detail?: string,
): void {
  try {
    const entry: DiagnosticEntry = {
      at: Date.now(),
      level,
      scope: clip(scope, 60) || "app",
      message: clip(message, MAX_MESSAGE),
    };
    if (detail) entry.detail = clip(detail, MAX_DETAIL);
    const entries = [...readRaw(), entry].slice(-MAX_ENTRIES);
    write(entries);
  } catch {
    /* Diagnostics must never break the app. */
  }
}

export function logDiagnosticError(scope: string, error: unknown, context?: string): void {
  const message = error instanceof Error ? error.message : String(error ?? "Unknown error");
  const detail =
    error instanceof Error
      ? [context, error.name, error.stack].filter(Boolean).join("\n")
      : context;
  logDiagnostic("error", scope, message || "Unknown error", detail);
}

export function loadDiagnostics(): DiagnosticEntry[] {
  return readRaw();
}

let uninstallListeners: (() => void) | null = null;
let listenerRefs = 0;

/** Capture uncaught errors and unhandled rejections into the local ring buffer. */
export function installDiagnosticListeners(): () => void {
  listenerRefs += 1;
  if (!uninstallListeners && typeof window !== "undefined") {
    const onError = (event: ErrorEvent) => {
      logDiagnosticError(
        "window",
        event.error ?? event.message,
        `${event.filename ?? ""}:${event.lineno ?? 0}:${event.colno ?? 0}`,
      );
    };
    const onRejection = (event: PromiseRejectionEvent) => {
      logDiagnosticError("promise", event.reason);
    };
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    uninstallListeners = () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }
  return () => {
    listenerRefs = Math.max(0, listenerRefs - 1);
    if (listenerRefs === 0 && uninstallListeners) {
      uninstallListeners();
      uninstallListeners = null;
    }
  };
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function timestampForFile(date: Date): string {
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

export function buildDiagnosticReport(): string {
  const entries = readRaw();
  const lines = [
    "Lume 诊断日志",
    `导出时间: ${new Date().toISOString()}`,
    `应用版本: ${APP_VERSION}`,
    `平台: ${Capacitor.getPlatform()}`,
    `最近条目: ${entries.length}`,
    "说明: 已自动隐藏 API Key、令牌、密码与 base64 数据；仅包含本机最近运行记录。",
    "",
  ];
  for (const entry of entries) {
    lines.push(
      `[${new Date(entry.at).toISOString()}] [${entry.level}] [${entry.scope}] ${entry.message}`,
    );
    if (entry.detail) lines.push(entry.detail);
  }
  if (entries.length === 0) lines.push("(暂无日志)");
  return lines.join("\n");
}

function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export async function exportDiagnosticReport(): Promise<{
  displayName: string;
  count: number;
}> {
  const entries = readRaw();
  const report = buildDiagnosticReport();
  const displayName = `lume-diagnostics-${timestampForFile(new Date())}.txt`;
  if (Capacitor.isNativePlatform()) {
    await LumeFiles.saveBase64ToDownloads({
      base64: utf8ToBase64(report),
      displayName,
      mime: "text/plain",
    });
  } else if (typeof document !== "undefined") {
    const blob = new Blob([report], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = displayName;
    link.click();
    URL.revokeObjectURL(url);
  }
  return { displayName, count: entries.length };
}
