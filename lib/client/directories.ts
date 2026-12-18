import { Capacitor } from "@capacitor/core";

import { LumeFiles } from "@/lib/client/files";
import type { AuthorizedDirectory } from "@/lib/types";

export const DIRECTORIES_STORAGE_KEY = "lume.directories.v1";

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function loadAuthorizedDirectories(): AuthorizedDirectory[] {
  try {
    const raw = localStorage.getItem(DIRECTORIES_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is Record<string, unknown> =>
          isRecord(item) &&
          typeof item.uri === "string" &&
          typeof item.name === "string",
      )
      .map((item) => ({
        uri: item.uri as string,
        name: item.name as string,
        addedAt: typeof item.addedAt === "number" ? item.addedAt : Date.now(),
      }));
  } catch {
    return [];
  }
}

export function saveAuthorizedDirectories(list: AuthorizedDirectory[]): void {
  try {
    localStorage.setItem(DIRECTORIES_STORAGE_KEY, JSON.stringify(list));
  } catch {
    /* Storage unavailable; ignore. */
  }
}

export async function pickAuthorizedDirectory(): Promise<AuthorizedDirectory> {
  if (!Capacitor.isNativePlatform()) {
    throw new Error("浏览器预览无法选择本机目录，请在安卓应用中使用。");
  }
  const picked = await LumeFiles.pickDirectory();
  const now = Date.now();
  const normalized: AuthorizedDirectory = {
    uri: picked.uri,
    name: picked.name || "已授权目录",
    addedAt: now,
  };
  const list = loadAuthorizedDirectories().filter((item) => item.uri !== normalized.uri);
  list.push(normalized);
  saveAuthorizedDirectories(list);
  return normalized;
}

export function removeAuthorizedDirectory(uri: string): AuthorizedDirectory[] {
  const list = loadAuthorizedDirectories().filter((item) => item.uri !== uri);
  saveAuthorizedDirectories(list);
  return list;
}

/** Check which stored directories still have a persisted SAF grant. */
export async function checkAuthorizedDirectories(): Promise<{
  valid: AuthorizedDirectory[];
  invalid: AuthorizedDirectory[];
}> {
  const list = loadAuthorizedDirectories();
  if (!Capacitor.isNativePlatform()) return { valid: [], invalid: list };
  try {
    const result = await LumeFiles.persistedDirectories();
    const readable = new Set(
      result.directories
        .filter((item) => item.readable && item.writable)
        .map((item) => item.uri),
    );
    return {
      valid: list.filter((item) => readable.has(item.uri)),
      invalid: list.filter((item) => !readable.has(item.uri)),
    };
  } catch {
    return { valid: [], invalid: list };
  }
}

/** Find an authorized directory by uri or name inside the given list. */
export function findAuthorizedDirectory(
  list: AuthorizedDirectory[],
  reference: string | undefined,
): AuthorizedDirectory | undefined {
  const value = (reference ?? "").trim();
  if (!value) return list[0];
  return (
    list.find((item) => item.uri === value) ||
    list.find((item) => item.name === value) ||
    list.find((item) => item.name.toLowerCase() === value.toLowerCase())
  );
}
