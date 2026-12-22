import { CLIENT_CONFIG } from "@/lib/client/config";
import { LumeHttp } from "@/lib/client/http";
import { friendlyHttpError, friendlyNetworkError } from "@/lib/client/errors";
import { getSecret, removeSecret, setSecret } from "@/lib/client/secure-storage";
import { newId } from "@/lib/client/storage";
import { providerAuthHeaders, type ApiStyle } from "@/lib/client/upstream";
import { officialVideoProtocol } from "@/lib/official-video-catalog";
import { hostOf, additionalProviderModels, type MediaKind } from "@/lib/media-catalog";
import { chatCapabilities, chatModel, chatProtocol, readDeclaration, sanitizeDeclaration, sanitizeRouting } from "@/lib/client/model-routing";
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
  refreshed?: boolean;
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
  entries?: ModelOption[];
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
    if (id.length > MAX_MODEL_ID_LENGTH && options.required) {
      throw new ProviderValidationError(`模型 ID 长度超过 ${MAX_MODEL_ID_LENGTH} 个字符，请检查后再保存。`);
    }
    if (options.required && /[\r\n]/.test(id)) throw new ProviderValidationError("模型 ID 不能包含换行。");
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      label: label || id,
      ...(description ? { description } : {}),
      ...(capabilities ? { capabilities } : {}),
      ...(isRecord(entry) ? {
        routing: sanitizeRouting(entry.routing),
        declared: sanitizeDeclaration(entry.declared),
        verified: sanitizeRouting(entry.verified),
      } : {}),
    });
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
  const changedOrigin = existing && new URL(existing.baseUrl).origin !== new URL(baseUrl).origin;
  if (changedOrigin && oldKey && !keyInput && !input.clearKey) {
    throw new ProviderValidationError("服务商地址已更换，请为新地址重新填写密钥或使用新增服务商。");
  }
  let hasKey = Boolean(oldKey);
  if (input.clearKey) {
    await removeSecret(secretKey(id));
    hasKey = false;
  } else if (keyInput) {
    await setSecret(secretKey(id), keyInput);
    hasKey = true;
  }

  if (existing) {
    const original = new Map(existing.models.map(m => [m.id, m]));
    for (const model of models) {
      const prior = original.get(model.id);
      model.verified = existing.baseUrl === baseUrl && existing.apiStyle === input.apiStyle && !keyInput && !input.clearKey
        ? prior?.verified : undefined;
      if (existing.baseUrl !== baseUrl && prior && !input.refreshed) model.declared = undefined;
    }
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
  try {
    writeMetas(existing ? providers.map(item => item.id === existing.id ? meta : item) : [...providers, meta]);
  } catch (error) {
    // Keep credential and metadata revisions in sync on storage quota errors.
    if (keyInput || input.clearKey) {
      if (oldKey) await setSecret(secretKey(id), oldKey);
      else await removeSecret(secretKey(id));
    }
    throw error;
  }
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
    const model = provider.models.find((item) => chatModel(item, provider.baseUrl));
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
        .filter((model) => chatModel(model, provider.baseUrl))
        .map((model) => ({
          id: model.id,
          label: model.label,
          chatApiStyle: chatProtocol(model, provider.apiStyle),
          ...(model.description ? { description: model.description } : {}),
          capabilities: chatCapabilities(model),
        })),
    }))
    .filter((provider) => provider.models.length > 0);
  return {
    providers: groups,
    defaultSelection: groups.length ? { providerId: groups[0].id, model: groups[0].models[0].id } : null,
    configured: groups.length > 0,
    defaults: {
      temperature: CLIENT_CONFIG.defaultTemperature,
    },
    limits: {
      maxMessages: CLIENT_CONFIG.maxMessages,
      maxMessageChars: CLIENT_CONFIG.maxMessageChars,
      maxTotalChars: CLIENT_CONFIG.maxTotalChars,
      maxSystemPromptChars: CLIENT_CONFIG.maxSystemPromptChars,
    },
  };
}

function forChat(meta: ProviderMeta, id: string, apiKey: string): StoredProvider {
  const entry = meta.models.find(m => m.id === id)!;
  return { ...meta, apiKey, apiStyle: chatProtocol(entry, meta.apiStyle),
    models: meta.models.map(m => m === entry ? { ...m, capabilities: chatCapabilities(m) } : m) };
}

/** A completed request verifies a route, not every optional model capability. */
export function recordSuccess(provider: StoredProvider, id: string, kind: MediaKind | "chat", protocol: string) {
  const providers = loadMetas();
  const current = providers.find(p => p.id === provider.id && p.updatedAt === provider.updatedAt && p.baseUrl === provider.baseUrl);
  const model = current?.models.find(m => m.id === id);
  if (!model || !current) return;
  const previous = model.verified;
  if (previous?.uses?.includes(kind) && (kind === "chat" ? previous.chat : previous[kind]?.protocol) === protocol) return;
  model.verified = sanitizeRouting({ ...previous, uses: [...(previous?.uses ?? []), kind],
    [kind]: kind === "chat" ? protocol : { protocol } });
  try { writeMetas(providers); } catch { /* A cache miss must not turn a completed task into a failed request. */ }
}

export async function resolveChatProvider(
  providerId: string | undefined,
  model: string,
): Promise<ResolveChatResult> {
  const metas = loadMetas();
  if (providerId) {
    const meta = metas.find((item) => item.id === providerId);
    if (!meta) return { message: "指定的服务商不存在。" };
    const selected = meta.models.find(item => item.id === model);
    if (!selected) {
      return { message: "所选模型不属于这个服务商。" };
    }
    if (!chatModel(selected, meta.baseUrl)) {
      return { message: "此模型未启用对话用途，请检查服务商中的模型配置。" };
    }
    const apiKey = await getSecret(secretKey(meta.id));
    return { provider: forChat(meta, model, apiKey) };
  }

  const matches = metas.filter((provider) =>
    provider.models.some((item) => item.id === model && chatModel(item, provider.baseUrl)),
  );
  if (matches.length === 1) {
    const meta = matches[0];
    const apiKey = await getSecret(secretKey(meta.id));
    return { provider: forChat(meta, model, apiKey) };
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
  const official = officialVideoProtocol(hostOf(baseUrl));
  if (official && official !== "ark-video" && official !== "dashscope-video") {
    const local = additionalProviderModels(baseUrl);
    return { ok: true, models: local.models, entries: local.models.map(id => ({ id, label: id })),
      notice: "已读取内置官方视频目录，未校验 API 凭证或账号权限。" };
  }
  const apiStyle: ApiStyle = input.apiStyle ?? existing?.apiStyle ?? "chat";
  const apiKey =
    typeof input.apiKey === "string" && input.apiKey.trim()
      ? input.apiKey.trim()
      : existing && new URL(existing.baseUrl).origin === new URL(baseUrl).origin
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
      direct: !!official,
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
    const fetched: ModelOption[] = [];
    let skipped = 0;
    const seen = new Set<string>();
    if (Array.isArray(list)) {
      for (const entry of list) {
        let id = "";
        if (typeof entry === "string") id = entry.trim();
        else if (entry && typeof entry === "object") {
          const item = entry as Record<string, unknown>;
          const candidate = item.id ?? item.model_name ?? item.name ?? item.model;
          id = typeof candidate === "string" ? candidate.trim() : "";
        }
        if (!id || id.length > MAX_MODEL_ID_LENGTH || /[\n\r]/.test(id)) { skipped++; continue; }
        if (seen.has(id)) continue;
        seen.add(id);
        fetched.push({ id, label: id, declared: isRecord(entry) ? readDeclaration(entry) : undefined });
      }
    }
    const extra = additionalProviderModels(baseUrl);
    const supplemented = extra.models.filter(
      (id) => id.length <= MAX_MODEL_ID_LENGTH && !seen.has(id),
    );
    const entries = [...supplemented.map(id => ({ id, label: id })), ...fetched];
    const models = entries.map(m => m.id);
    if (models.length === 0) {
      return { ok: false, message: "接口没有返回可用模型，请手动填写模型 ID。" };
    }
    return {
      ok: true,
      models,
      entries,
      notice: [supplemented.length ? extra.notice : "", skipped ? `有 ${skipped} 条记录的 ID 为空、过长或含换行，未加入。` : ""].filter(Boolean).join(" "),
    };
  } catch {
    return { ok: false, message: "模型列表响应无法解析。" };
  }
}
