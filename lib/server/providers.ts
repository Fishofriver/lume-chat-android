import "server-only";

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import type { ApiStyle } from "@/lib/server/config";
import { serverConfig } from "@/lib/server/config";
import { additionalProviderModels, isChatModel } from "@/lib/media-catalog";
import { providerAuthHeaders } from "@/lib/server/upstream";

export interface ProviderModel {
  id: string;
  label: string;
}

export interface StoredProvider {
  id: string;
  name: string;
  baseUrl: string;
  apiStyle: ApiStyle;
  apiKey: string;
  models: ProviderModel[];
  createdAt: number;
  updatedAt: number;
}

export interface PublicProvider {
  id: string;
  name: string;
  baseUrl: string;
  apiStyle: ApiStyle;
  hasKey: boolean;
  models: ProviderModel[];
  createdAt: number;
  updatedAt: number;
}

export interface SaveProviderInput {
  id?: string;
  name: string;
  baseUrl: string;
  apiStyle: ApiStyle;
  apiKey?: string;
  clearKey?: boolean;
  models: string[];
}

export interface ResolveChatResult {
  provider?: StoredProvider;
  message?: string;
}

export interface ProviderModelsInput {
  id?: string;
  baseUrl?: string;
  apiStyle?: ApiStyle;
  apiKey?: string;
}

export interface ProviderModelsResult {
  ok: boolean;
  models?: string[];
  message?: string;
  notice?: string;
}

export class ProviderValidationError extends Error {}

const DATA_DIR = process.env.LUME_DATA_DIR
  ? path.resolve(process.env.LUME_DATA_DIR)
  : path.join(process.cwd(), "data");
const PROVIDERS_FILE = path.join(DATA_DIR, "providers.json");
const MAX_PROVIDERS = 50;
const MAX_MODELS = 300;
const MAX_MODEL_ID_LENGTH = 200;

function normalizeBaseUrl(value: string): string {
  let raw = value.trim();
  if (!raw) return "";
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) raw = `https://${raw}`;
  raw = raw.replace(/\/+$/, "");
  try {
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") return "";
    if (!url.pathname || url.pathname === "/") url.pathname = "/v1";
    return url.toString().replace(/\/+$/, "");
  } catch {
    return "";
  }
}

function normalizeModelId(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function normalizeModels(values: unknown, options: { required: boolean }): ProviderModel[] {
  if (!Array.isArray(values)) {
    if (options.required) throw new ProviderValidationError("请至少添加一个模型。");
    return [];
  }
  const out: ProviderModel[] = [];
  const seen = new Set<string>();
  for (const entry of values) {
    let id = "";
    let label = "";
    if (typeof entry === "string") {
      id = entry.trim();
      label = id;
    } else if (entry && typeof entry === "object") {
      const item = entry as Record<string, unknown>;
      id = normalizeModelId(item.id);
      label =
        typeof item.label === "string" && item.label.trim()
          ? item.label.trim()
          : id;
    }
    if (!id || id.length > MAX_MODEL_ID_LENGTH || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, label: label || id });
    if (out.length >= MAX_MODELS) break;
  }
  if (options.required && out.length === 0) {
    throw new ProviderValidationError("请至少添加一个有效模型。");
  }
  return out;
}

function parseEnvModels(): ProviderModel[] {
  const raw = process.env.MODELS_JSON;
  const fallbackId = (process.env.OPENAI_MODEL || process.env.DEFAULT_MODEL || "").trim();
  if (raw && raw.trim()) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) return normalizeModels(parsed, { required: false });
    } catch {
      console.error("[providers] MODELS_JSON is not valid JSON; no env provider was imported.");
    }
  }
  return fallbackId ? [{ id: fallbackId, label: fallbackId }] : [];
}

function seedProviderFromEnv(): StoredProvider | null {
  const baseUrl = normalizeBaseUrl(process.env.OPENAI_BASE_URL || "");
  const models = parseEnvModels();
  if (!baseUrl || models.length === 0) return null;
  const styleValue = (process.env.OPENAI_API_STYLE || "chat").toLowerCase();
  const apiStyle: ApiStyle =
    styleValue === "responses" || styleValue === "messages" ? styleValue : "chat";
  const now = Date.now();
  return {
    id: "env-default",
    name: "默认接口",
    baseUrl,
    apiStyle,
    apiKey: (process.env.OPENAI_API_KEY || "").trim(),
    models,
    createdAt: now,
    updatedAt: now,
  };
}

function sanitizeStoredProvider(value: unknown): StoredProvider | null {
  if (!value || typeof value !== "object") return null;
  const item = value as Record<string, unknown>;
  if (typeof item.id !== "string" || !item.id.trim()) return null;
  const baseUrl = normalizeBaseUrl(typeof item.baseUrl === "string" ? item.baseUrl : "");
  if (!baseUrl) return null;
  const apiStyle: ApiStyle =
    item.apiStyle === "responses" || item.apiStyle === "messages" ? item.apiStyle : "chat";
  const now = Date.now();
  let models: ProviderModel[];
  try {
    models = normalizeModels(item.models, { required: true });
  } catch {
    return null;
  }
  return {
    id: item.id,
    name:
      typeof item.name === "string" && item.name.trim()
        ? item.name.trim().slice(0, 80)
        : "未命名服务商",
    baseUrl,
    apiStyle,
    apiKey: typeof item.apiKey === "string" ? item.apiKey : "",
    models,
    createdAt:
      typeof item.createdAt === "number" && Number.isFinite(item.createdAt)
        ? item.createdAt
        : now,
    updatedAt:
      typeof item.updatedAt === "number" && Number.isFinite(item.updatedAt)
        ? item.updatedAt
        : now,
  };
}

function readFileProviders(): StoredProvider[] {
  if (!fs.existsSync(PROVIDERS_FILE)) return [];
  try {
    const raw: unknown = JSON.parse(fs.readFileSync(PROVIDERS_FILE, "utf8"));
    const list: unknown[] = Array.isArray(raw)
      ? raw
      : raw && typeof raw === "object" && Array.isArray((raw as Record<string, unknown>).providers)
        ? ((raw as Record<string, unknown>).providers as unknown[])
        : [];
    return list
      .map(sanitizeStoredProvider)
      .filter((provider): provider is StoredProvider => Boolean(provider));
  } catch {
    console.error("[providers] Could not read providers.json; provider list is empty.");
    return [];
  }
}

function writeProviders(providers: StoredProvider[]): void {
  fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  try {
    fs.chmodSync(DATA_DIR, 0o700);
  } catch {
    /* Best-effort on filesystems that do not support POSIX modes. */
  }
  const tmp = `${PROVIDERS_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ version: 1, providers }, null, 2), {
    encoding: "utf8",
    mode: 0o600,
  });
  try {
    fs.chmodSync(tmp, 0o600);
  } catch {
    /* Best-effort. */
  }
  fs.renameSync(tmp, PROVIDERS_FILE);
}

function loadProviders(): StoredProvider[] {
  if (fs.existsSync(PROVIDERS_FILE)) return readFileProviders();
  const seeded = seedProviderFromEnv();
  if (seeded) {
    try {
      writeProviders([seeded]);
    } catch (error) {
      console.error(
        "[providers] Could not seed the env provider:",
        error instanceof Error ? error.message : "unknown error",
      );
    }
    return [seeded];
  }
  return [];
}

function toPublic(provider: StoredProvider): PublicProvider {
  return {
    id: provider.id,
    name: provider.name,
    baseUrl: provider.baseUrl,
    apiStyle: provider.apiStyle,
    hasKey: Boolean(provider.apiKey),
    models: provider.models,
    createdAt: provider.createdAt,
    updatedAt: provider.updatedAt,
  };
}

export function listProviderConfigs(): StoredProvider[] {
  return loadProviders();
}

export function listPublicProviders(): PublicProvider[] {
  return loadProviders().map(toPublic);
}

export function getProviderConfig(id: string): StoredProvider | undefined {
  return loadProviders().find((provider) => provider.id === id);
}

export function defaultSelection():
  | { providerId: string; model: string }
  | null {
  const providers = loadProviders();
  for (const provider of providers) {
    const model = provider.models.find((item) => isChatModel(item.id));
    if (model) return { providerId: provider.id, model: model.id };
  }
  return null;
}

export function saveProvider(input: SaveProviderInput): PublicProvider {
  const providers = loadProviders();
  const name = input.name.trim();
  if (!name) throw new ProviderValidationError("服务商名称不能为空。");
  if (name.length > 80) throw new ProviderValidationError("服务商名称过长。");
  const baseUrl = normalizeBaseUrl(input.baseUrl);
  if (!baseUrl) throw new ProviderValidationError("接口地址格式不正确。");
  if (!(["chat", "responses", "messages"] as const).includes(input.apiStyle)) {
    throw new ProviderValidationError("接口类型不支持。");
  }
  const models = normalizeModels(input.models, { required: true });

  const existing = input.id
    ? providers.find((provider) => provider.id === input.id)
    : undefined;
  if (input.id && !existing) throw new ProviderValidationError("要编辑的服务商不存在。");
  if (!existing && input.id) throw new ProviderValidationError("服务商 ID 不正确。");
  if (!existing && providers.length >= MAX_PROVIDERS) {
    throw new ProviderValidationError("服务商数量已达上限。");
  }

  const keyInput = typeof input.apiKey === "string" ? input.apiKey.trim() : "";
  let apiKey = existing?.apiKey ?? "";
  if (input.clearKey) apiKey = "";
  else if (keyInput) apiKey = keyInput;

  const now = Date.now();
  const provider: StoredProvider = {
    id: existing?.id ?? crypto.randomUUID(),
    name,
    baseUrl,
    apiStyle: input.apiStyle,
    apiKey,
    models,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };

  const next = existing
    ? providers.map((item) => (item.id === existing.id ? provider : item))
    : [...providers, provider];
  writeProviders(next);
  return toPublic(provider);
}

export function deleteProvider(id: string): boolean {
  const providers = loadProviders();
  const next = providers.filter((provider) => provider.id !== id);
  if (next.length === providers.length) return false;
  writeProviders(next);
  return true;
}

export function resolveChatProvider(
  providerId: string | undefined,
  model: string,
): ResolveChatResult {
  const providers = loadProviders();
  if (providerId) {
    const provider = providers.find((item) => item.id === providerId);
    if (!provider) return { message: "指定的服务商不存在。" };
    if (!provider.models.some((item) => item.id === model)) {
      return { message: "所选模型不属于这个服务商。" };
    }
    if (!isChatModel(model)) {
      return { message: "这个模型不是对话模型，请在生图或生视频分区使用。" };
    }
    return { provider };
  }

  const matches = providers.filter((provider) =>
    provider.models.some((item) => item.id === model && isChatModel(item.id)),
  );
  if (matches.length === 1) return { provider: matches[0] };
  if (matches.length > 1) {
    return { message: "这个模型存在于多个服务商中，请明确选择服务商。" };
  }
  return { message: "模型不存在，请先在设置里添加服务商和模型。" };
}

export async function fetchProviderModels(
  input: ProviderModelsInput,
): Promise<ProviderModelsResult> {
  const existing = input.id ? getProviderConfig(input.id) : undefined;
  const baseUrl = normalizeBaseUrl(input.baseUrl || existing?.baseUrl || "");
  if (!baseUrl) return { ok: false, message: "请先填写有效的接口地址。" };
  const apiStyle: ApiStyle = input.apiStyle ?? existing?.apiStyle ?? "chat";
  const apiKey =
    typeof input.apiKey === "string" && input.apiKey.trim()
      ? input.apiKey.trim()
      : existing?.apiKey ?? "";

  let response: Response;
  try {
    response = await fetch(`${baseUrl}/models`, {
      method: "GET",
      headers: {
        ...providerAuthHeaders(apiKey, apiStyle),
        Accept: "application/json",
        "User-Agent": "lume-chat/1.0",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(Math.min(30_000, serverConfig.upstreamTimeoutMs)),
    });
  } catch {
    return { ok: false, message: "连接服务商失败，请检查接口地址和网络。" };
  }

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      return { ok: false, message: "API Key 无效，或这个账号没有读取模型列表的权限。" };
    }
    if (response.status === 404) {
      return { ok: false, message: "该接口不支持模型列表，请手动填写模型 ID。" };
    }
    if (response.status === 429) {
      return { ok: false, message: "服务商当前限流，请稍后再试。" };
    }
    return { ok: false, message: `读取模型列表失败（HTTP ${response.status}）。` };
  }

  try {
    const parsed: unknown = await response.json();
    const list = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === "object"
        ? (parsed as Record<string, unknown>).data ??
          (parsed as Record<string, unknown>).models ??
          []
        : [];
    const fetched: string[] = [];
    const seen = new Set<string>();
    if (Array.isArray(list)) {
      for (const entry of list) {
        let id = "";
        if (typeof entry === "string") id = entry.trim();
        else if (entry && typeof entry === "object") {
          const item = entry as Record<string, unknown>;
          const candidate = item.id ?? item.name ?? item.model;
          id = typeof candidate === "string" ? candidate.trim() : "";
        }
        if (!id || id.length > MAX_MODEL_ID_LENGTH || seen.has(id)) continue;
        seen.add(id);
        fetched.push(id);
        if (fetched.length >= MAX_MODELS) break;
      }
    }
    const extra = additionalProviderModels(baseUrl);
    const supplemented = extra.models.filter(
      (id) => id.length <= MAX_MODEL_ID_LENGTH && !seen.has(id),
    );
    const models = [...supplemented, ...fetched].slice(0, MAX_MODELS);
    if (models.length === 0) {
      return { ok: false, message: "接口没有返回可用模型，请手动填写模型 ID。" };
    }
    return {
      ok: true,
      models,
      ...(supplemented.length > 0 ? { notice: extra.notice } : {}),
    };
  } catch {
    return { ok: false, message: "模型列表响应无法解析。" };
  }
}
