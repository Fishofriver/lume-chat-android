import { CLIENT_CONFIG } from "@/lib/client/config";
import { LumeHttp } from "@/lib/client/http";
import { friendlyHttpError, friendlyNetworkError } from "@/lib/client/errors";
import { getSecret, removeSecret, setSecret } from "@/lib/client/secure-storage";
import { newId } from "@/lib/client/storage";
import { providerAuthHeaders, type ApiStyle } from "@/lib/client/upstream";
import { additionalProviderModels, isChatModel } from "@/lib/media-catalog";
import type { ModelOption, ModelsResponse, ProviderRecord } from "@/lib/types";
import { sanitizeModelCapabilities } from "@/lib/client/model-capabilities";

export interface StoredProvider {
  id: string;
  name: string;
  baseUrl: string;
  apiStyle: ApiStyle;
  apiKey: string;
  models: ModelOption[];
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
  models: Array<string | ModelOption>;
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

export interface ResolveChatResult {
  provider?: StoredProvider;
  message?: string;
}

export interface ProviderMeta {
  id: string;
  name: string;
  baseUrl: string;
  apiStyle: ApiStyle;
  models: ModelOption[];
  createdAt: number;
  updatedAt: number;
}

export class ProviderValidationError extends Error {}

const STORAGE_KEY = "lume.providers.v1";
const SECRET_PREFIX = "provider:";
const MAX_PROVIDERS = 50;
const MAX_MODELS = 300;
const MAX_MODEL_ID_LENGTH = 200;

function secretKey(id: string): string {
  return `${SECRET_PREFIX}${id}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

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

function normalizeModels(values: unknown, options: { required: boolean }): ModelOption[] {
  if (!Array.isArray(values)) {
    if (options.required) throw new ProviderValidationError("请至少添加一个模型。");
    return [];
  }
  const out: ModelOption[] = [];
  const seen = new Set<string>();
  for (const entry of values) {
    let id = "";
    let label = "";
    let description = "";
    let capabilities: ModelOption["capabilities"];
    if (typeof entry === "string") {
      id = entry.trim();
      label = id;
    } else if (entry && typeof entry === "object") {
      const item = entry as Record<string, unknown>;
      id = typeof item.id === "string" ? item.id.trim() : "";
      label =
        typeof item.label === "string" && item.label.trim()
          ? item.label.trim()
          : id;
      description =
        typeof item.description === "string" ? item.description.trim().slice(0, 500) : "";
      capabilities = sanitizeModelCapabilities(item.capabilities);
    }
    if (!id || id.length > MAX_MODEL_ID_LENGTH || seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      label: label || id,
      ...(description ? { description } : {}),
      ...(capabilities ? { capabilities } : {}),
    });
    if (out.length >= MAX_MODELS) break;
  }
  if (options.required && out.length === 0) {
    throw new ProviderValidationError("请至少添加一个有效模型。");
  }
  return out;
}

function sanitizeMeta(value: unknown): ProviderMeta | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== "string" || !value.id.trim()) return null;
  const baseUrl = normalizeBaseUrl(typeof value.baseUrl === "string" ? value.baseUrl : "");
  if (!baseUrl) return null;
  const apiStyle: ApiStyle =
    value.apiStyle === "responses" || value.apiStyle === "messages"
      ? value.apiStyle
      : "chat";
  let models: ModelOption[];
  try {
    models = normalizeModels(value.models, { required: true });
  } catch {
    return null;
  }
  const now = Date.now();
  return {
    id: value.id,
    name:
      typeof value.name === "string" && value.name.trim()
        ? value.name.trim().slice(0, 80)
        : "未命名服务商",
    baseUrl,
    apiStyle,
    models,
    createdAt:
      typeof value.createdAt === "number" && Number.isFinite(value.createdAt)
        ? value.createdAt
        : now,
    updatedAt:
      typeof value.updatedAt === "number" && Number.isFinite(value.updatedAt)
        ? value.updatedAt
        : now,
  };
}

function loadMetas(): ProviderMeta[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    const list = isRecord(parsed) && Array.isArray(parsed.providers)
      ? parsed.providers
      : Array.isArray(parsed)
        ? parsed
        : [];
    return list
      .map(sanitizeMeta)
      .filter((item): item is ProviderMeta => Boolean(item));
  } catch {
    return [];
  }
}

function writeMetas(providers: ProviderMeta[]): void {
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ version: 1, providers }),
    );
  } catch {
    throw new Error("无法保存服务商配置，请检查本机存储空间。");
  }
}

export function listProviderMetas(): ProviderMeta[] {
  return loadMetas();
}

export async function getStoredProvider(id: string): Promise<StoredProvider | null> {
  const meta = loadMetas().find((item) => item.id === id);
  if (!meta) return null;
  const apiKey = await getSecret(secretKey(meta.id));
  return { ...meta, apiKey };
}

export async function listPublicProviders(): Promise<ProviderRecord[]> {
  const metas = loadMetas();
  return Promise.all(
    metas.map(async (meta) => ({
      ...meta,
      hasKey: Boolean(await getSecret(secretKey(meta.id))),
    })),
  );
}

export async function saveProvider(input: SaveProviderInput): Promise<ProviderRecord> {
  const providers = loadMetas();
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
  if (!existing && providers.length >= MAX_PROVIDERS) {
    throw new ProviderValidationError("服务商数量已达上限。");
  }

  const keyInput = typeof input.apiKey === "string" ? input.apiKey.trim() : "";
  const id = existing?.id ?? newId();
  const oldKey = existing ? await getSecret(secretKey(id)) : "";
  let hasKey = Boolean(oldKey);
  if (input.clearKey) {
    await removeSecret(secretKey(id));
    hasKey = false;
  } else if (keyInput) {
    await setSecret(secretKey(id), keyInput);
    hasKey = true;
  }

  const now = Date.now();
  const meta: ProviderMeta = {
    id,
    name,
    baseUrl,
    apiStyle: input.apiStyle,
    models,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
  writeMetas(
    existing
      ? providers.map((item) => (item.id === existing.id ? meta : item))
      : [...providers, meta],
  );
  return { ...meta, hasKey };
}

export async function deleteProvider(id: string): Promise<void> {
  const providers = loadMetas();
  const next = providers.filter((provider) => provider.id !== id);
  if (next.length === providers.length) {
    throw new ProviderValidationError("要删除的服务商不存在。");
  }
  writeMetas(next);
  await removeSecret(secretKey(id));
}

export function defaultSelection(): { providerId: string; model: string } | null {
  for (const provider of loadMetas()) {
    const model = provider.models.find((item) => isChatModel(item.id));
    if (model) return { providerId: provider.id, model: model.id };
  }
  return null;
}

export function getModelsResponse(): ModelsResponse {
  const groups = loadMetas()
    .map((provider) => ({
      id: provider.id,
      name: provider.name,
      models: provider.models
        .filter((model) => isChatModel(model.id))
        .map((model) => ({
          id: model.id,
          label: model.label,
          ...(model.description ? { description: model.description } : {}),
          ...(model.capabilities ? { capabilities: model.capabilities } : {}),
        })),
    }))
    .filter((provider) => provider.models.length > 0);
  return {
    providers: groups,
    defaultSelection: defaultSelection(),
    configured: groups.length > 0,
    defaults: {
      temperature: CLIENT_CONFIG.defaultTemperature,
      maxTokens: CLIENT_CONFIG.maxOutputTokens,
    },
    limits: {
      maxMessages: CLIENT_CONFIG.maxMessages,
      maxMessageChars: CLIENT_CONFIG.maxMessageChars,
      maxTotalChars: CLIENT_CONFIG.maxTotalChars,
      maxSystemPromptChars: CLIENT_CONFIG.maxSystemPromptChars,
    },
  };
}

export async function resolveChatProvider(
  providerId: string | undefined,
  model: string,
): Promise<ResolveChatResult> {
  const metas = loadMetas();
  if (providerId) {
    const meta = metas.find((item) => item.id === providerId);
    if (!meta) return { message: "指定的服务商不存在。" };
    if (!meta.models.some((item) => item.id === model)) {
      return { message: "所选模型不属于这个服务商。" };
    }
    if (!isChatModel(model)) {
      return { message: "这个模型不是对话模型，请在生图或生视频分区使用。" };
    }
    const apiKey = await getSecret(secretKey(meta.id));
    return { provider: { ...meta, apiKey } };
  }

  const matches = metas.filter((provider) =>
    provider.models.some((item) => item.id === model && isChatModel(item.id)),
  );
  if (matches.length === 1) {
    const meta = matches[0];
    const apiKey = await getSecret(secretKey(meta.id));
    return { provider: { ...meta, apiKey } };
  }
  if (matches.length > 1) {
    return { message: "这个模型存在于多个服务商中，请明确选择服务商。" };
  }
  return { message: "模型不存在，请先在设置里添加服务商和模型。" };
}

export async function fetchProviderModels(
  input: ProviderModelsInput,
): Promise<ProviderModelsResult> {
  const existing = input.id
    ? loadMetas().find((provider) => provider.id === input.id)
    : undefined;
  const baseUrl = normalizeBaseUrl(input.baseUrl || existing?.baseUrl || "");
  if (!baseUrl) return { ok: false, message: "请先填写有效的接口地址。" };
  const apiStyle: ApiStyle = input.apiStyle ?? existing?.apiStyle ?? "chat";
  const apiKey =
    typeof input.apiKey === "string" && input.apiKey.trim()
      ? input.apiKey.trim()
      : existing
        ? await getSecret(secretKey(existing.id))
        : "";

  let response;
  try {
    response = await LumeHttp.getJson({
      url: `${baseUrl}/models`,
      headers: {
        ...providerAuthHeaders(apiKey, apiStyle),
        Accept: "application/json",
      },
      timeoutMs: Math.min(
        CLIENT_CONFIG.modelFetchTimeoutMs,
        CLIENT_CONFIG.chatIdleTimeoutMs,
      ),
    });
  } catch (error) {
    return { ok: false, message: friendlyNetworkError(error) };
  }

  if (!response.ok) {
    const status = response.status ?? 0;
    if (status === 401 || status === 403) {
      return { ok: false, message: friendlyHttpError(status, undefined, "models") };
    }
    if (status === 404) {
      return { ok: false, message: friendlyHttpError(status, undefined, "models") };
    }
    if (status === 429) {
      return { ok: false, message: friendlyHttpError(status, undefined, "models") };
    }
    if (!status) {
      return { ok: false, message: friendlyHttpError(0) };
    }
    return { ok: false, message: friendlyHttpError(status, undefined, "models") };
  }

  try {
    const parsed: unknown = JSON.parse(response.body ?? "");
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
