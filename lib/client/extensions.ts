import { registerPlugin, type PluginListenerHandle } from "@capacitor/core";

import { getSecret, removeSecret, setSecret } from "@/lib/client/secure-storage";

export const RUNTIME_PLUGIN_ID = "lume.runtime.linux";
export const OFFICE_PLUGIN_ID = "lume.office.libreoffice";
export const DEFAULT_PLUGIN_SOURCE_URL =
  "https://github.com/Fishofriver/lume-chat-plugins/releases/latest/download/index.json";

export interface PluginIndexEntry {
  id: string;
  name: string;
  version: string;
  abi: string;
  type: string;
  description?: string;
  changelog?: string[];
  size: number;
  installedSize?: number;
  sha256: string;
  signature?: string;
  downloadUrl?: string;
  mirrors?: string[];
  minAppVersion?: string;
  dependencies?: string[];
  permissions?: string[];
}

export interface InstalledPlugin extends PluginIndexEntry {
  installedAt: number;
  sizeOnDisk: number;
  previousVersion?: string;
  enabled?: boolean;
  local?: boolean;
  localSha256?: string;
}

export interface PluginStorageInfo {
  freeBytes: number;
  totalBytes: number;
  pluginsBytes: number;
  abi: string;
  appVersion: string;
}

export interface PluginDownloadProgress {
  pluginId: string;
  phase: "downloading" | "verifying" | "extracting" | "done" | string;
  received?: number;
  total?: number;
  percent?: number;
  entries?: number;
  extractedBytes?: number;
}

export interface RuntimeProbeResult {
  ok: boolean;
  exitCode: number;
  durationMs: number;
  output: string;
  memoryKb: number;
  abi: string;
  appVersion: string;
}

export interface OfficeProbeResult {
  ok: boolean;
  exitCode: number;
  durationMs: number;
  output: string;
  abi: string;
}

export interface OfficeConvertResult {
  ok: boolean;
  fileName: string;
  mime: string;
  base64: string;
  exitCode: number;
  durationMs: number;
  output: string;
}

export interface OfficeComposeResult {
  ok: boolean;
  fileName: string;
  mime: string;
  base64: string;
  exitCode: number;
  durationMs: number;
  output: string;
}

interface LumeExtensionsPlugin {
  fetchIndex(options: { url: string; token?: string }): Promise<{
    plugins: PluginIndexEntry[];
    generatedAt?: string;
    indexUrl?: string;
  }>;
  installPlugin(options: {
    id: string;
    indexUrl: string;
    token?: string;
    version?: string;
  }): Promise<{ installed: InstalledPlugin }>;
  cancelInstall(options: { id: string }): Promise<{ cancelled: boolean }>;
  installLocalPlugin(options: { fileName?: string; dataBase64: string }): Promise<{ installed: InstalledPlugin }>;
  pickLocalPlugin(): Promise<{ installed: InstalledPlugin }>;
  listInstalled(): Promise<{ plugins: InstalledPlugin[] }>;
  setPluginEnabled(options: { id: string; enabled: boolean }): Promise<InstalledPlugin>;
  uninstallPlugin(options: { id: string }): Promise<{ removed: boolean }>;
  rollbackPlugin(options: { id: string }): Promise<InstalledPlugin>;
  getStorageInfo(): Promise<PluginStorageInfo>;
  deviceAbi(): Promise<{ abi: string; abis: string[] }>;
  probeRuntime(): Promise<RuntimeProbeResult>;
  probeOffice(): Promise<OfficeProbeResult>;
  convertWithOffice(options: {
    inputName: string;
    inputBase64: string;
    target: string;
  }): Promise<OfficeConvertResult>;
  composeWithOffice(options: {
    specJson: string;
    format: string;
    fileName?: string;
  }): Promise<OfficeComposeResult>;
  addListener(
    eventName: "downloadProgress",
    listener: (data: PluginDownloadProgress) => void,
  ): Promise<PluginListenerHandle>;
}

export const LumeExtensions = registerPlugin<LumeExtensionsPlugin>("LumeExtensions");

const SOURCE_KEY = "lume.plugins.source.v1";
const INDEX_CACHE_KEY = "lume.plugins.index-cache.v1";
const INDEX_TOKEN_KEY = "plugin-index-token";
const AUTO_UPDATE_KEY = "lume.plugins.auto-update.v1";

interface CachedIndex {
  url: string;
  fetchedAt: number;
  plugins: PluginIndexEntry[];
}

export function loadPluginSource(): { url: string } {
  try {
    const raw = window.localStorage.getItem(SOURCE_KEY);
    if (!raw) return { url: DEFAULT_PLUGIN_SOURCE_URL };
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && typeof (parsed as { url?: unknown }).url === "string") {
      const url = (parsed as { url: string }).url.trim();
      return { url: url || DEFAULT_PLUGIN_SOURCE_URL };
    }
  } catch {
    /* fall through */
  }
  return { url: DEFAULT_PLUGIN_SOURCE_URL };
}

export function savePluginSource(url: string): void {
  try {
    window.localStorage.setItem(SOURCE_KEY, JSON.stringify({ url: url.trim() }));
  } catch {
    /* ignore */
  }
}

export function loadCachedPluginIndex(url: string): CachedIndex | null {
  try {
    const raw = window.localStorage.getItem(INDEX_CACHE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const cache = parsed as CachedIndex;
    if (!Array.isArray(cache.plugins)) return null;
    if (url && cache.url !== url) return null;
    return cache;
  } catch {
    return null;
  }
}

export function cachePluginIndex(url: string, plugins: PluginIndexEntry[], fetchedAt = Date.now()): void {
  try {
    window.localStorage.setItem(
      INDEX_CACHE_KEY,
      JSON.stringify({ url, fetchedAt, plugins } satisfies CachedIndex),
    );
  } catch {
    /* ignore */
  }
}

export async function getPluginIndexToken(): Promise<string> {
  return getSecret(INDEX_TOKEN_KEY);
}

export async function setPluginIndexToken(token: string): Promise<void> {
  if (token.trim()) await setSecret(INDEX_TOKEN_KEY, token.trim());
  else await removeSecret(INDEX_TOKEN_KEY);
}

export function loadPluginAutoUpdate(): boolean {
  try {
    return window.localStorage.getItem(AUTO_UPDATE_KEY) === "1";
  } catch {
    return false;
  }
}

export function savePluginAutoUpdate(enabled: boolean): void {
  try {
    if (enabled) window.localStorage.setItem(AUTO_UPDATE_KEY, "1");
    else window.localStorage.removeItem(AUTO_UPDATE_KEY);
  } catch {
    /* ignore */
  }
}

export function describeExtensionError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return message.replace(/^Error:\s*/i, "").trim() || "操作失败";
}

export function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${bytes} B`;
}

export function comparePluginVersions(left: string, right: string): number {
  const normalize = (value: string) => value.trim().replace(/^v/i, "");
  const a = normalize(left);
  const b = normalize(right);
  const parse = (value: string) => {
    const [core, suffix] = value.split(/[-+]/, 2);
    return { parts: core.split(".").map((part) => Number.parseInt(part, 10) || 0), suffix };
  };
  const pa = parse(a);
  const pb = parse(b);
  const count = Math.max(pa.parts.length, pb.parts.length);
  for (let i = 0; i < count; i++) {
    const x = pa.parts[i] ?? 0;
    const y = pb.parts[i] ?? 0;
    if (x !== y) return x < y ? -1 : 1;
  }
  if (Boolean(pa.suffix) !== Boolean(pb.suffix)) return pa.suffix ? -1 : 1;
  if (pa.suffix && pb.suffix) return pa.suffix < pb.suffix ? -1 : pa.suffix > pb.suffix ? 1 : 0;
  return 0;
}

export function isPluginActive(
  plugin: { enabled?: boolean } | null | undefined,
): boolean {
  return Boolean(plugin && plugin.enabled !== false);
}

export async function isPluginReady(id: string): Promise<boolean> {
  try {
    const { plugins } = await LumeExtensions.listInstalled();
    return isPluginActive(plugins.find((plugin) => plugin.id === id));
  } catch {
    return false;
  }
}
