"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Check,
  KeyRound,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";

import {
  deleteProvider,
  fetchProviderModels,
  listPublicProviders,
  saveProvider,
} from "@/lib/client/providers";
import { Select } from "@/components/Select";
import { CAPABILITY_SETTING_OPTIONS } from "@/lib/client/model-capabilities";
import type {
  CapabilitySetting,
  ModelCapabilities,
  ModelOption,
  ProviderApiStyle,
  ProviderRecord,
} from "@/lib/types";

interface ProviderManagerProps {
  onProvidersChanged: () => void | Promise<void>;
}

interface ProviderFormState {
  id?: string;
  name: string;
  baseUrl: string;
  apiStyle: ProviderApiStyle;
  apiKey: string;
  hasKey: boolean;
  modelsText: string;
}

const STYLE_OPTIONS: Array<{
  value: ProviderApiStyle;
  label: string;
  hint: string;
}> = [
  {
    value: "chat",
    label: "OpenAI Chat Completions",
    hint: "GPT、Grok、DeepSeek、Kimi 等大多数兼容接口",
  },
  {
    value: "responses",
    label: "OpenAI Responses",
    hint: "支持 Responses API 的服务商或中转站",
  },
  {
    value: "messages",
    label: "Anthropic Messages",
    hint: "Claude 及兼容 Anthropic Messages 的接口",
  },
];

function emptyForm(): ProviderFormState {
  return {
    name: "",
    baseUrl: "",
    apiStyle: "chat",
    apiKey: "",
    hasKey: false,
    modelsText: "",
  };
}

function parseModelsText(value: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const line of value.split(/\r?\n/)) {
    const id = line.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

export function ProviderManager({ onProvidersChanged }: ProviderManagerProps) {
  const [providers, setProviders] = useState<ProviderRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [form, setForm] = useState<ProviderFormState | null>(null);
  const [saving, setSaving] = useState(false);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [fetchedModels, setFetchedModels] = useState<string[]>([]);
  const [selectedFetched, setSelectedFetched] = useState<string[]>([]);
  const [modelSearch, setModelSearch] = useState("");
  const [capabilityMap, setCapabilityMap] = useState<Record<string, ModelCapabilities>>({});
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const loadProviders = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setProviders(await listPublicProviders());
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "读取服务商失败。");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadProviders();
  }, [loadProviders]);

  function beginAdd() {
    setError("");
    setNotice("");
    setDeletingId(null);
    setFetchedModels([]);
    setSelectedFetched([]);
    setModelSearch("");
    setCapabilityMap({});
    setForm(emptyForm());
  }

  function beginEdit(provider: ProviderRecord) {
    setError("");
    setNotice("");
    setDeletingId(null);
    setFetchedModels([]);
    setSelectedFetched([]);
    setModelSearch("");
    const caps: Record<string, ModelCapabilities> = {};
    for (const model of provider.models) {
      if (model.capabilities && Object.keys(model.capabilities).length > 0) {
        caps[model.id] = { ...model.capabilities };
      }
    }
    setCapabilityMap(caps);
    setForm({
      id: provider.id,
      name: provider.name,
      baseUrl: provider.baseUrl,
      apiStyle: provider.apiStyle,
      apiKey: "",
      hasKey: provider.hasKey,
      modelsText: provider.models.map((model) => model.id).join("\n"),
    });
  }

  function closeForm() {
    setForm(null);
    setError("");
    setNotice("");
    setFetchedModels([]);
    setSelectedFetched([]);
    setModelSearch("");
    setCapabilityMap({});
  }

  function updateForm(patch: Partial<ProviderFormState>) {
    setForm((previous) => (previous ? { ...previous, ...patch } : previous));
  }

  async function handleFetchModels() {
    if (!form) return;
    if (!form.baseUrl.trim()) {
      setError("请先填写接口地址。");
      return;
    }
    setFetchingModels(true);
    setError("");
    setNotice("");
    try {
      const data = await fetchProviderModels({
          id: form.id,
          baseUrl: form.baseUrl.trim(),
          apiStyle: form.apiStyle,
          ...(form.apiKey.trim() ? { apiKey: form.apiKey.trim() } : {}),
      });
      if (!data.ok) {
        throw new Error(data.message || "读取模型列表失败。");
      }
      const incoming = Array.isArray(data.models) ? data.models : [];
      setFetchedModels(Array.from(new Set(incoming)));
      setSelectedFetched([]);
      setModelSearch("");
      setNotice(
        data.notice
          ? `${data.notice} 本次共 ${incoming.length} 个模型，请勾选要使用的模型，再点“加入已选”。`
          : `接口返回了 ${incoming.length} 个模型，请勾选要使用的模型，再点“加入已选”。`,
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "读取模型列表失败。");
    } finally {
      setFetchingModels(false);
    }
  }

  async function handleSave() {
    if (!form) return;
    const modelIds = parseModelsText(form.modelsText);
    if (!form.name.trim()) {
      setError("请填写服务商名称。");
      return;
    }
    if (!form.baseUrl.trim()) {
      setError("请填写接口地址。");
      return;
    }
    if (modelIds.length === 0) {
      setError("请至少填写一个模型 ID。");
      return;
    }
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const existingModels = new Map<string, ModelOption>();
      if (form.id) {
        const existingProvider = providers.find((item) => item.id === form.id);
        for (const model of existingProvider?.models ?? []) {
          existingModels.set(model.id, model);
        }
      }
      const models: Array<string | ModelOption> = modelIds.map((id) => {
        const old = existingModels.get(id);
        const capabilities = capabilityMap[id];
        return {
          id,
          label: old?.label ?? id,
          ...(old?.description ? { description: old.description } : {}),
          ...(capabilities && Object.keys(capabilities).length > 0
            ? { capabilities }
            : {}),
        };
      });
      await saveProvider({
          ...(form.id ? { id: form.id } : {}),
          name: form.name.trim(),
          baseUrl: form.baseUrl.trim(),
          apiStyle: form.apiStyle,
          ...(form.apiKey.trim() ? { apiKey: form.apiKey.trim() } : {}),
          models,
      });
      setProviders(await listPublicProviders());
      setForm(null);
      setNotice("服务商已保存。");
      await onProvidersChanged();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "保存服务商失败。");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    setDeleteBusy(true);
    setError("");
    setNotice("");
    try {
      await deleteProvider(id);
      setProviders(await listPublicProviders());
      setDeletingId(null);
      setNotice("服务商已删除。");
      if (form?.id === id) setForm(null);
      await onProvidersChanged();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "删除服务商失败。");
    } finally {
      setDeleteBusy(false);
    }
  }

  const styleLabel = (style: ProviderApiStyle) =>
    STYLE_OPTIONS.find((item) => item.value === style)?.label ?? style;

  const existingModelSet = new Set(
    form ? parseModelsText(form.modelsText) : [],
  );
  const filteredFetched = fetchedModels.filter((id) =>
    id.toLowerCase().includes(modelSearch.trim().toLowerCase()),
  );
  const selectedAddCount = selectedFetched.filter(
    (id) => !existingModelSet.has(id),
  ).length;

  function toggleFetchedModel(id: string) {
    setSelectedFetched((previous) =>
      previous.includes(id)
        ? previous.filter((item) => item !== id)
        : [...previous, id],
    );
  }

  function selectAllFiltered() {
    const selectable = filteredFetched.filter((id) => !existingModelSet.has(id));
    setSelectedFetched((previous) =>
      Array.from(new Set([...previous, ...selectable])),
    );
  }

  function addSelectedModels() {
    if (!form) return;
    const chosen = selectedFetched.filter((id) => !existingModelSet.has(id));
    if (chosen.length === 0) return;
    const merged = Array.from(
      new Set([...parseModelsText(form.modelsText), ...chosen]),
    );
    updateForm({ modelsText: merged.join("\n") });
    setSelectedFetched([]);
    setNotice(`已加入 ${chosen.length} 个模型，保存服务商后生效。`);
  }

  const parsedModelIds = form ? parseModelsText(form.modelsText) : [];

  if (form) {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-ink">
              {form.id ? "编辑服务商" : "添加服务商"}
            </h3>
            <p className="mt-1 text-[11px] leading-5 text-muted">
              API Key 会加密保存在本机安全存储中（Android Keystore），不会写入页面存储，也不会再返回给页面。
            </p>
          </div>
          <button
            type="button"
            onClick={closeForm}
            aria-label="关闭服务商编辑"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-black/5 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:hover:bg-white/[0.07]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-danger/25 bg-danger/[0.05] px-3 py-2 text-xs leading-5 text-danger"
          >
            {error}
          </div>
        )}
        {notice && (
          <div
            role="status"
            className="flex items-start gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.06] px-3 py-2 text-xs leading-5 text-emerald-700 dark:text-emerald-300"
          >
            <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{notice}</span>
          </div>
        )}

        <div className="space-y-3">
          <div>
            <label htmlFor="provider-name" className="mb-1 block text-xs font-medium text-muted">
              名称
            </label>
            <input
              id="provider-name"
              value={form.name}
              onChange={(event) => updateForm({ name: event.target.value })}
              placeholder="例如：GPT、Grok、Claude、DeepSeek"
              maxLength={80}
              autoComplete="off"
              spellCheck={false}
              className="h-10 w-full rounded-xl border border-line bg-canvas px-3 text-sm text-ink outline-none transition placeholder:text-faint focus:border-accent focus-visible:ring-2 focus-visible:ring-accent"
            />
            <p className="mt-1 text-[11px] leading-5 text-faint">
              这个名称会作为模型下拉框里的分组名。
            </p>
          </div>

          <div>
            <label htmlFor="provider-base-url" className="mb-1 block text-xs font-medium text-muted">
              接口地址 base URL
            </label>
            <input
              id="provider-base-url"
              value={form.baseUrl}
              onChange={(event) => updateForm({ baseUrl: event.target.value })}
              placeholder="https://api.example.com/v1"
              inputMode="url"
              autoCapitalize="off"
              autoComplete="off"
              spellCheck={false}
              className="h-10 w-full rounded-xl border border-line bg-canvas px-3 text-sm text-ink outline-none transition placeholder:text-faint focus:border-accent focus-visible:ring-2 focus-visible:ring-accent"
            />
            <p className="mt-1 text-[11px] leading-5 text-faint">
              填 API 根地址（通常以 /v1 结尾），不是完整的 /chat/completions 地址。
            </p>
          </div>

          <div>
            <label htmlFor="provider-style" className="mb-1 block text-xs font-medium text-muted">
              接口类型
            </label>
            <Select
              id="provider-style"
              value={form.apiStyle}
              onChange={(value) =>
                updateForm({ apiStyle: value as ProviderApiStyle })
              }
              options={STYLE_OPTIONS.map((item) => ({
                value: item.value,
                label: item.label,
                description: item.hint,
              }))}
              title="接口类型"
              className="h-10 px-3 text-sm"
            />
            <p className="mt-1 text-[11px] leading-5 text-faint">
              {STYLE_OPTIONS.find((item) => item.value === form.apiStyle)?.hint}
            </p>
          </div>

          <div>
            <label htmlFor="provider-api-key" className="mb-1 block text-xs font-medium text-muted">
              API Key
            </label>
            <div className="relative">
              <KeyRound
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-faint"
                aria-hidden="true"
              />
              <input
                id="provider-api-key"
                type="password"
                value={form.apiKey}
                onChange={(event) => updateForm({ apiKey: event.target.value })}
                placeholder={
                  form.hasKey
                    ? "已保存，留空保持不变"
                    : "可留空（用于不需要 Key 的本地服务）"
                }
                autoComplete="new-password"
                spellCheck={false}
                className="h-10 w-full rounded-xl border border-line bg-canvas pl-9 pr-3 text-sm text-ink outline-none transition placeholder:text-faint focus:border-accent focus-visible:ring-2 focus-visible:ring-accent"
              />
            </div>
            <p className="mt-1 text-[11px] leading-5 text-faint">
              {form.hasKey
                ? "已有一个密钥保存在本机安全存储中；留空保存不会覆盖它。"
                : "密钥只保存在本机，用于直接请求服务商；页面不会回显已保存的密钥。"}
            </p>
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between gap-2">
              <label htmlFor="provider-models" className="block text-xs font-medium text-muted">
                模型 ID（每行一个）
              </label>
              <button
                type="button"
                onClick={() => void handleFetchModels()}
                disabled={fetchingModels || saving || !form.baseUrl.trim()}
                className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] font-medium text-accent transition hover:bg-accent-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${fetchingModels ? "animate-spin" : ""}`}
                  aria-hidden="true"
                />
                {fetchingModels ? "读取中…" : "拉取可选模型"}
              </button>
            </div>
            <textarea
              id="provider-models"
              value={form.modelsText}
              onChange={(event) => updateForm({ modelsText: event.target.value })}
              rows={5}
              spellCheck={false}
              placeholder={"model-a\nmodel-b"}
              className="w-full resize-y rounded-xl border border-line bg-canvas px-3 py-2.5 font-mono text-xs leading-6 text-ink outline-none transition placeholder:text-faint focus:border-accent focus-visible:ring-2 focus-visible:ring-accent"
            />
            <p className="mt-1 text-[11px] leading-5 text-faint">
              可以先拉取模型、只勾选需要的；也可以手动填写。拉取失败时手动填写即可。
            </p>
          </div>

          {parsedModelIds.length > 0 && (
            <div className="rounded-xl border border-line bg-canvas/60 p-3">
              <p className="text-xs font-medium text-ink">模型能力覆盖（可选）</p>
              <p className="mt-1 text-[11px] leading-5 text-faint">
                「自动」按模型名称判断；也可手动标记是否支持视觉、工具调用与推理参数。DeepSeek V4 / V4.1 Flash 会自动识别为视觉模型。
              </p>
              <div className="mt-2 space-y-2">
                {parsedModelIds.map((id) => {
                  const caps = capabilityMap[id] ?? {};
                  const select = (key: keyof ModelCapabilities, label: string) => (
                    <Select
                      value={caps[key] ?? "auto"}
                      onChange={(value) =>
                        setCapabilityMap((previous) => {
                          const next = { ...(previous[id] ?? {}) };
                          if (value === "auto") delete next[key];
                          else next[key] = value as CapabilitySetting;
                          const updated = { ...previous };
                          if (Object.keys(next).length === 0) delete updated[id];
                          else updated[id] = next;
                          return updated;
                        })
                      }
                      options={CAPABILITY_SETTING_OPTIONS}
                      title={`${id} ${label}`}
                      className="h-8 px-2 text-[11px]"
                    />
                  );
                  return (
                    <div
                      key={id}
                      className="grid grid-cols-[minmax(0,1fr)_repeat(3,5.5rem)] items-center gap-2"
                    >
                      <span className="min-w-0 truncate font-mono text-[11px] text-ink" title={id}>
                        {id}
                      </span>
                      {select("vision", "视觉")}
                      {select("tools", "工具")}
                      {select("reasoning", "推理")}
                    </div>
                  );
                })}
              </div>
              <div className="mt-1 grid grid-cols-[minmax(0,1fr)_repeat(3,5.5rem)] gap-2 text-[10px] text-faint">
                <span />
                <span>视觉</span>
                <span>工具</span>
                <span>推理</span>
              </div>
            </div>
          )}

          {fetchedModels.length > 0 && (
            <div className="rounded-xl border border-line bg-canvas/60 p-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-medium text-ink">
                    接口返回的模型（{fetchedModels.length}）
                  </p>
                  <p className="mt-0.5 text-[11px] leading-5 text-faint">
                    只勾选需要的模型，再点“加入已选”。
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setFetchedModels([]);
                    setSelectedFetched([]);
                    setModelSearch("");
                  }}
                  aria-label="关闭模型选择"
                  className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-black/5 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:hover:bg-white/[0.07]"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>

              <div className="mt-3 flex gap-2">
                <input
                  value={modelSearch}
                  onChange={(event) => setModelSearch(event.target.value)}
                  aria-label="搜索模型 ID"
                  placeholder="搜索模型 ID"
                  autoComplete="off"
                  spellCheck={false}
                  className="h-8 min-w-0 flex-1 rounded-lg border border-line bg-surface px-2.5 text-xs text-ink outline-none transition placeholder:text-faint focus:border-accent focus-visible:ring-2 focus-visible:ring-accent"
                />
                <button
                  type="button"
                  onClick={selectAllFiltered}
                  className="rounded-lg px-2 py-1 text-[11px] font-medium text-muted transition hover:bg-black/5 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:hover:bg-white/10"
                >
                  全选筛选
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedFetched([])}
                  className="rounded-lg px-2 py-1 text-[11px] font-medium text-muted transition hover:bg-black/5 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:hover:bg-white/10"
                >
                  清空
                </button>
              </div>

              <div className="mt-2 max-h-60 overflow-y-auto rounded-lg border border-line bg-surface">
                {filteredFetched.length === 0 ? (
                  <p className="px-3 py-4 text-center text-xs text-muted">
                    没有匹配的模型。
                  </p>
                ) : (
                  filteredFetched.map((id) => {
                    const added = existingModelSet.has(id);
                    const checked = added || selectedFetched.includes(id);
                    return (
                      <label
                        key={id}
                        className={`flex items-center gap-2.5 border-b border-line/60 px-3 py-2 last:border-b-0 ${
                          added
                            ? "cursor-default opacity-70"
                            : "cursor-pointer hover:bg-black/[0.03] dark:hover:bg-white/[0.04]"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={added}
                          onChange={() => toggleFetchedModel(id)}
                          className="h-4 w-4 shrink-0 accent-accent"
                        />
                        <span className="min-w-0 flex-1 break-all font-mono text-[11px] text-ink">
                          {id}
                        </span>
                        {added ? (
                          <span className="shrink-0 rounded-full bg-accent-soft px-1.5 py-0.5 text-[10px] text-accent">
                            已加入
                          </span>
                        ) : null}
                      </label>
                    );
                  })
                )}
              </div>

              <div className="mt-3 flex items-center justify-between gap-2">
                <span className="text-[11px] text-faint">
                  已选 {selectedAddCount} 个待加入
                </span>
                <button
                  type="button"
                  onClick={addSelectedModels}
                  disabled={selectedAddCount === 0}
                  className="rounded-lg bg-accent px-3 py-1.5 text-[11px] font-medium text-white transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50"
                >
                  加入已选（{selectedAddCount}）
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line/70 pt-3">
          <button
            type="button"
            onClick={closeForm}
            className="rounded-xl px-3.5 py-2 text-sm font-medium text-muted transition hover:bg-black/5 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:hover:bg-white/[0.06]"
          >
            取消
          </button>
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving}
            className="rounded-xl bg-accent px-4 py-2 text-sm font-medium text-white transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saving ? "保存中…" : "保存服务商"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-ink">服务商</h3>
          <p className="mt-1 text-[11px] leading-5 text-muted">
            GPT、Grok、Claude、DeepSeek 等都可以分别添加。每个服务商的模型会在模型下拉框中分组显示。
          </p>
        </div>
        <button
          type="button"
          onClick={beginAdd}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-accent px-3 py-2 text-xs font-medium text-white shadow-sm transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          添加
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-danger/25 bg-danger/[0.05] px-3 py-2 text-xs leading-5 text-danger"
        >
          {error}
        </div>
      )}
      {notice && (
        <div
          role="status"
          className="rounded-xl border border-emerald-500/25 bg-emerald-500/[0.06] px-3 py-2 text-xs leading-5 text-emerald-700 dark:text-emerald-300"
        >
          {notice}
        </div>
      )}

      {loading ? (
        <p className="py-6 text-center text-xs text-muted">正在读取服务商…</p>
      ) : providers.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line px-4 py-8 text-center">
          <p className="text-sm font-medium text-ink">还没有服务商</p>
          <p className="mt-1 text-xs leading-5 text-muted">
            点右上角“添加”，填写接口地址、API Key 和模型即可。
          </p>
        </div>
      ) : (
        <ul className="space-y-2">
          {providers.map((provider) => {
            const deleting = deletingId === provider.id;
            return (
              <li
                key={provider.id}
                className="rounded-2xl border border-line bg-canvas/60 p-3.5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-semibold text-ink">
                        {provider.name}
                      </span>
                      <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[10px] font-medium text-accent">
                        {styleLabel(provider.apiStyle)}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                          provider.hasKey
                            ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                            : "bg-amber-500/10 text-amber-700 dark:text-amber-300"
                        }`}
                      >
                        {provider.hasKey ? "密钥已保存" : "无密钥"}
                      </span>
                    </div>
                    <p className="mt-1 truncate font-mono text-[10px] text-faint">
                      {provider.baseUrl}
                    </p>
                    <p className="mt-1 text-[11px] text-muted">
                      {provider.models.length} 个模型
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {deleting ? (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleDelete(provider.id)}
                          disabled={deleteBusy}
                          className="rounded-lg bg-danger px-2.5 py-1.5 text-[11px] font-medium text-white transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger disabled:opacity-50"
                        >
                          确认删除
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletingId(null)}
                          disabled={deleteBusy}
                          className="rounded-lg px-2 py-1.5 text-[11px] font-medium text-muted transition hover:bg-black/5 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:hover:bg-white/10"
                        >
                          取消
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => beginEdit(provider)}
                          aria-label={`编辑服务商：${provider.name}`}
                          title="编辑"
                          className="grid h-8 w-8 place-items-center rounded-lg text-muted transition hover:bg-black/5 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:hover:bg-white/10"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletingId(provider.id)}
                          aria-label={`删除服务商：${provider.name}`}
                          title="删除"
                          className="grid h-8 w-8 place-items-center rounded-lg text-faint transition hover:bg-danger/10 hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <p className="rounded-xl bg-canvas px-3 py-2.5 text-[11px] leading-5 text-muted">
        API Key 加密保存在本机安全存储中（Android Keystore），不会写入
        localStorage 或对话记录，也不会返回给页面。
      </p>
    </div>
  );
}
