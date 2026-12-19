import { Capacitor } from "@capacitor/core";

import { DEFAULT_UPDATE_SOURCE } from "@/lib/client/app-info";
import { LumeHttp, newRequestId } from "@/lib/client/http";
import type { UpdateChannel } from "@/lib/types";

export interface UpdateInfo {
  version: string;
  url: string;
  notes: string;
  source: string;
  checkedAt: number;
  channel?: UpdateChannel;
  /** Name of the downloaded APK asset, when the source provides it. */
  fileName?: string;
  /** APK size in bytes, when provided by the release metadata. */
  size?: number;
  /** SHA-256 hex digest of the APK, when provided by the release metadata. */
  sha256?: string;
}

export interface UpdateCheckResult {
  info?: UpdateInfo;
  error?: string;
}

const UPDATE_STORAGE_KEY = "lume.update.v1";

function parseVersion(value: string): { core: number[]; pre: string[] } {
  const cleaned = value.trim().replace(/^v/i, "").split("+")[0];
  const dashIndex = cleaned.indexOf("-");
  const coreText = dashIndex >= 0 ? cleaned.slice(0, dashIndex) : cleaned;
  const preText = dashIndex >= 0 ? cleaned.slice(dashIndex + 1) : "";
  return {
    core: coreText.split(".").map((part) => {
      const parsed = Number.parseInt(part.replace(/[^\d].*$/, ""), 10);
      return Number.isFinite(parsed) ? parsed : 0;
    }),
    pre: preText ? preText.split(".") : [],
  };
}

export function compareVersions(a: string, b: string): number {
  const left = parseVersion(a);
  const right = parseVersion(b);
  const length = Math.max(left.core.length, right.core.length);
  for (let index = 0; index < length; index += 1) {
    const diff = (left.core[index] ?? 0) - (right.core[index] ?? 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  if (left.pre.length === 0 && right.pre.length === 0) return 0;
  // A version without a pre-release suffix ranks above one with it.
  if (left.pre.length === 0) return 1;
  if (right.pre.length === 0) return -1;
  const preLength = Math.max(left.pre.length, right.pre.length);
  for (let index = 0; index < preLength; index += 1) {
    const l = left.pre[index];
    const r = right.pre[index];
    if (l === undefined) return -1;
    if (r === undefined) return 1;
    const lNum = /^\d+$/.test(l);
    const rNum = /^\d+$/.test(r);
    if (lNum && rNum) {
      const diff = Number(l) - Number(r);
      if (diff !== 0) return diff > 0 ? 1 : -1;
    } else if (lNum !== rNum) {
      return lNum ? -1 : 1;
    } else if (l !== r) {
      return l < r ? -1 : 1;
    }
  }
  return 0;
}

export function isNewerVersion(version: string, current: string): boolean {
  return compareVersions(version, current) > 0;
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}

const VERSION_RE = /^\d+(\.\d+){1,3}([-+][\w.-]+)?$/;

function normalizeSha256(value: unknown): string | undefined {
  const raw = stringValue(value).trim().toLowerCase().replace(/^sha256:/, "");
  return /^[0-9a-f]{64}$/.test(raw) ? raw : undefined;
}

interface ParsedRelease {
  info: UpdateInfo;
  prerelease: boolean;
  channel?: UpdateChannel;
}

function parseReleaseRecord(
  record: Record<string, unknown>,
  source: string,
  checkedAt: number,
  requestedChannel: UpdateChannel,
): ParsedRelease | null {
  const versionRaw =
    stringValue(record.version) ||
    stringValue(record.tag_name) ||
    stringValue(record.name);
  const version = versionRaw.trim().replace(/^v/i, "");
  if (!VERSION_RE.test(version)) return null;
  let url = source;
  let assetUrl = "";
  let assetName: string | undefined;
  let assetSize: number | undefined;
  let assetSha256: string | undefined;
  if (Array.isArray(record.assets)) {
    for (const asset of record.assets) {
      if (!asset || typeof asset !== "object") continue;
      const item = asset as Record<string, unknown>;
      const name = stringValue(item.name);
      const candidate =
        stringValue(item.browser_download_url) || stringValue(item.url);
      if (!candidate) continue;
      if (!assetUrl) {
        assetUrl = candidate;
        assetName = name || undefined;
        if (typeof item.size === "number" && item.size > 0) assetSize = item.size;
        assetSha256 = normalizeSha256(item.digest) ?? normalizeSha256(item.sha256);
      }
      if (name.toLowerCase().endsWith(".apk")) {
        assetUrl = candidate;
        assetName = name;
        assetSize = typeof item.size === "number" && item.size > 0 ? item.size : undefined;
        assetSha256 = normalizeSha256(item.digest) ?? normalizeSha256(item.sha256);
        break;
      }
    }
  }
  const pageUrl =
    stringValue(record.html_url) ||
    stringValue(record.url) ||
    stringValue(record.downloadUrl);
  url = assetUrl || pageUrl || source;
  const notes =
    stringValue(record.notes) ||
    stringValue(record.body) ||
    stringValue(record.changelog);
  const explicitChannel =
    record.channel === "beta" || record.channel === "stable"
      ? record.channel
      : undefined;
  const prerelease =
    record.prerelease === true ||
    version.includes("-") ||
    explicitChannel === "beta";
  const topLevelSha256 = normalizeSha256(record.sha256) ?? assetSha256;
  const topLevelSize =
    typeof record.size === "number" && record.size > 0 ? record.size : assetSize;
  const topLevelName =
    stringValue(record.fileName) ||
    stringValue(record.assetName) ||
    assetName ||
    undefined;
  return {
    info: {
      version,
      url,
      notes: notes.trim().slice(0, 20000),
      source,
      checkedAt,
      channel: prerelease ? "beta" : requestedChannel,
      fileName: topLevelName,
      size: topLevelSize,
      sha256: topLevelSha256,
    },
    prerelease,
    channel: explicitChannel,
  };
}

interface PayloadResult {
  info?: UpdateInfo;
  error?: string;
}

function parsePayload(
  text: string,
  source: string,
  checkedAt: number,
  channel: UpdateChannel,
): PayloadResult {
  const trimmed = text.trim();
  if (!trimmed) return { error: "更新源返回了空内容。" };
  let parsed: unknown = null;
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return { error: "更新源返回的内容无法解析为 JSON。" };
    }
  }
  if (Array.isArray(parsed)) {
    const releases = parsed
      .filter(
        (item): item is Record<string, unknown> =>
          Boolean(item) && typeof item === "object" && !Array.isArray(item),
      )
      .map((item) => parseReleaseRecord(item, source, checkedAt, channel))
      .filter((item): item is ParsedRelease => item !== null);
    if (releases.length === 0) {
      return { error: "更新源中没有可识别的发布版本。" };
    }
    const allowed = releases.filter((item) => {
      if (channel === "beta") return true;
      return !item.prerelease && item.channel !== "beta";
    });
    if (allowed.length === 0) {
      return { error: "更新源中没有符合当前版本渠道的版本。" };
    }
    const best = [...allowed].sort((a, b) =>
      compareVersions(b.info.version, a.info.version),
    )[0];
    return { info: best.info };
  }
  if (parsed && typeof parsed === "object") {
    const record = parsed as Record<string, unknown>;
    const channels = record.channels;
    if (channels && typeof channels === "object" && !Array.isArray(channels)) {
      const entry = (channels as Record<string, unknown>)[channel];
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
        return {
          error: `更新源未提供${channel === "beta" ? "预览版" : "正式版"}渠道的信息。`,
        };
      }
      const release = parseReleaseRecord(
        entry as Record<string, unknown>,
        source,
        checkedAt,
        channel,
      );
      if (!release) {
        return { error: "更新源返回的内容无法识别（版本号格式不正确）。" };
      }
      if (channel === "stable" && release.prerelease) {
        return { error: "更新源提供的是预发布版本，当前渠道为正式版。" };
      }
      return { info: release.info };
    }
    const release = parseReleaseRecord(record, source, checkedAt, channel);
    if (!release) {
      return { error: "更新源返回的内容无法识别（版本号格式不正确）。" };
    }
    if (
      channel === "stable" &&
      (release.prerelease || release.channel === "beta")
    ) {
      return { error: "更新源提供的是预发布版本，当前渠道为正式版。" };
    }
    return { info: release.info };
  }
  if (parsed !== null) {
    return { error: "更新源返回的内容无法识别。" };
  }
  const version = trimmed.replace(/^v/i, "");
  if (!VERSION_RE.test(version)) {
    return {
      error:
        "更新源返回的内容无法识别（需要 GitHub Release JSON、版本信息 JSON 或版本号文本）。",
    };
  }
  if (channel === "stable" && version.includes("-")) {
    return { error: "更新源提供的是预发布版本，当前渠道为正式版。" };
  }
  return {
    info: {
      version,
      url: source,
      notes: "",
      source,
      checkedAt,
      channel,
    },
  };
}

export function parseUpdatePayload(
  text: string,
  source: string,
  checkedAt = Date.now(),
  channel: UpdateChannel = "stable",
): UpdateInfo | null {
  return parsePayload(text, source, checkedAt, channel).info ?? null;
}

export function loadUpdateInfo(): UpdateInfo | null {
  try {
    const raw = window.localStorage.getItem(UPDATE_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const record = parsed as Record<string, unknown>;
    const version = stringValue(record.version);
    if (!version) return null;
    const size =
      typeof record.size === "number" && Number.isFinite(record.size) && record.size > 0
        ? record.size
        : undefined;
    return {
      version,
      url: stringValue(record.url),
      notes: stringValue(record.notes),
      source: stringValue(record.source),
      checkedAt:
        typeof record.checkedAt === "number" && Number.isFinite(record.checkedAt)
          ? record.checkedAt
          : Date.now(),
      channel:
        record.channel === "beta" || record.channel === "stable"
          ? record.channel
          : undefined,
      fileName: stringValue(record.fileName) || undefined,
      size,
      sha256: normalizeSha256(record.sha256),
    };
  } catch {
    return null;
  }
}

export function saveUpdateInfo(info: UpdateInfo): void {
  try {
    window.localStorage.setItem(UPDATE_STORAGE_KEY, JSON.stringify(info));
  } catch {
    /* Update status persistence is optional. */
  }
}

export async function checkForUpdate(
  source?: string,
  channel: UpdateChannel = "stable",
): Promise<UpdateCheckResult> {
  const target = source?.trim() || DEFAULT_UPDATE_SOURCE;
  try {
    const parsedUrl = new URL(target);
    if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") {
      return { error: "更新源地址必须以 http:// 或 https:// 开头。" };
    }
  } catch {
    return { error: "更新源地址格式不正确。" };
  }
  try {
    let text = "";
    if (Capacitor.isNativePlatform()) {
      const response = await LumeHttp.getJson({
        url: target,
        headers: { Accept: "application/json" },
        requestId: newRequestId("update"),
        timeoutMs: 15000,
      });
      if (response.cancelled) return { error: "检查更新已取消。" };
      if (!response.ok) {
        return {
          error:
            response.status === 404
              ? "检查更新失败（HTTP 404），请确认更新源可访问或填写可用的更新源。"
              : `检查更新失败（HTTP ${response.status ?? "未知"}）。`,
        };
      }
      text = response.body ?? "";
    } else {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 15000);
      try {
        const response = await fetch(target, {
          headers: { Accept: "application/json" },
          signal: controller.signal,
        });
        if (!response.ok) {
          return { error: `检查更新失败（HTTP ${response.status}）。` };
        }
        text = await response.text();
      } finally {
        window.clearTimeout(timer);
      }
    }
    const parsed = parsePayload(text, target, Date.now(), channel);
    if (parsed.error || !parsed.info) {
      return { error: parsed.error ?? "更新源返回的内容无法识别。" };
    }
    return { info: parsed.info };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error ?? "");
    if (/timeout|timed out|abort/i.test(message)) {
      return { error: "检查更新超时，请稍后重试。" };
    }
    return { error: "检查更新失败，请检查网络或更新源地址。" };
  }
}
