"use client";

import { useCallback, useEffect, useRef, useState } from "react";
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
import { VIDEO_SERVICES, officialVideoProtocol } from "@/lib/official-video-catalog";
import { hostOf } from "@/lib/media-catalog";
import { ModelManager } from "@/components/ModelManager";
import type {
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
  const [entries, setEntries] = useState(() => new Map<string, ModelOption>());
  const fetchRevision = useRef(0);
  const refreshed = useRef(false);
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
    refreshed.current = false;
    setEntries(new Map());
    setForm(emptyForm());
  }

  function beginEdit(provider: ProviderRecord) {
    setError("");
    setNotice("");
    setDeletingId(null);
    refreshed.current = false;
    setEntries(new Map(provider.models.map(model => [model.id, model])));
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
    fetchRevision.current++;
    setFetchingModels(false);
    refreshed.current = false;
    setEntries(new Map());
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
    const revision = ++fetchRevision.current;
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
      if (revision !== fetchRevision.current) return;
      if (!data.ok) {
        throw new Error(data.message || "读取模型列表失败。");
      }
      refreshed.current = true;
      const incoming = data.entries ?? [];
      setEntries(current => {
        const next = new Map(current);
        for (const item of incoming) {
          const old = current.get(item.id);
          next.set(item.id, { ...item, ...old, declared: item.declared ?? old?.declared });
        }
        return next;
      });
      setNotice(`${data.notice ?? ""} 已读取 ${incoming.length} 个模型，勾选后直接保存。`);
    } catch (caught) {
      if (revision === fetchRevision.current) setError(caught instanceof Error ? caught.message : "读取模型列表失败。");
    } finally {
      if (revision === fetchRevision.current) setFetchingModels(false);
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
      const models = modelIds.map(id => entries.get(id) ?? { id, label: id });
      await saveProvider({
          ...(form.id ? { id: form.id } : {}),
          name: form.name.trim(),
          refreshed: refreshed.current,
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

  if (form) {
    const selected = new Set(parseModelsText(form.modelsText));
    const all = new Map(entries);
    for (const id of selected) if (!all.has(id)) all.set(id, { id, label: id });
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
          {!form.id && (
            <div className="space-y-2 rounded-xl border border-line p-3">
              <p className="text-xs font-medium text-muted">官方视频平台快捷配置</p>
              <div className="flex flex-wrap gap-2">
                {VIDEO_SERVICES.map(service => (
                  <button type="button" key={service.protocol} disabled={fetchingModels || saving}
                    className="rounded-lg border border-line px-2.5 py-1 text-xs text-ink hover:border-accent disabled:opacity-50"
                    onClick={() => {
                      setForm({ ...emptyForm(), name: service.name, baseUrl: service.baseUrl, modelsText: service.models[0] });
                      setEntries(new Map(service.models.map(id => [id, { id, label: id }])));
                      setNotice("已填入一个默认模型。可在模型列表勾选其他型号，请填写该开放平台的 API 凭证。");
                      setError("");
                    }}>
                    {service.name}
                  </button>
                ))}
              </div>
            </div>
          )}
          {officialVideoProtocol(hostOf(form.baseUrl)) === "kling-video" && (
            <p className="text-xs text-muted">请填写可灵开放平台的 API Key。旧版凭证可按 AccessKey:SecretKey 填写。</p>
          )}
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
              disabled={fetchingModels}
              onChange={(event) => {
                refreshed.current = false;
                updateForm({ baseUrl: event.target.value });
                setEntries(previous => new Map(Array.from(previous, ([id, model]) =>
                  [id, { ...model, declared: undefined, verified: undefined }])));
              }}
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

          {all.size > 0 && <ModelManager
            baseUrl={form.baseUrl}
            entries={Array.from(all.values())}
            selected={selected}
            onSelect={ids => {
              setEntries(previous => {
                const next = new Map(all);
                for (const [id, model] of previous) next.set(id, model);
                return next;
              });
              updateForm({ modelsText: Array.from(ids).join("\n") });
            }}
            onUpdate={items => setEntries(previous => {
              const next = new Map(previous);
              for (const item of items) next.set(item.id, item);
              return next;
            })}
          />}
          {error && <p role="alert" className="text-xs text-danger">{error}</p>}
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
            disabled={saving || fetchingModels}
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
