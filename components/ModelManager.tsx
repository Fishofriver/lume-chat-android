"use client";

import { useState } from "react";
import { Modal } from "@/components/Modal";
import { Select } from "@/components/Select";
import { CAPABILITY_SETTING_OPTIONS, resolveModelCapabilities } from "@/lib/client/model-capabilities";
import { chatCapabilities, identifyModel, PROTOCOL_NAMES, resolveMediaRoute, sanitizeRouting,
  TRANSPORT_NAMES, USE_LABELS, USES } from "@/lib/client/model-routing";
import { SUPPORTED_MEDIA_PROTOCOLS, type MediaKind } from "@/lib/media-catalog";
import type { MediaOverrides, ModelCapabilities, ModelOption, ModelUse, ProviderApiStyle } from "@/lib/types";

const field = "h-9 min-w-0 w-full rounded-lg border border-line bg-canvas px-2.5 text-xs text-ink focus:border-accent focus:outline-none";
const chip = "rounded-lg border border-line px-2.5 py-2 text-xs leading-4 text-muted aria-pressed:border-accent/50 aria-pressed:bg-accent-soft aria-pressed:text-accent";
const action = "rounded-lg bg-accent px-3 py-2 text-xs font-medium text-white disabled:opacity-45";
const uses = USES.map(value => ({ value, label: USE_LABELS[value] }));
const labels = { vision: "视觉理解", tools: "工具调用", reasoning: "推理参数" };
const chatTypes = [
  { value: "chat", label: "Chat Completions" }, { value: "responses", label: "Responses" },
  { value: "messages", label: "Anthropic Messages" },
];

function MediaFields({ baseUrl, model, kind, onChange }: {
  baseUrl: string; model: ModelOption; kind: MediaKind; onChange: (v: MediaOverrides) => void;
}) {
  const { spec, settings, reason, source } = resolveMediaRoute(baseUrl, model, kind);
  const config = model.routing?.[kind] ?? {};
  const update = (patch: MediaOverrides) => onChange({ ...config, ...patch });
  const video = kind === "video";
  const flags = video ? ["text", "first", "last", "pair", "references", "edit"] as const : ["text", "edit"] as const;
  const titles = { text: video ? "文生视频" : "文生图", first: "首帧", last: "尾帧", pair: "首尾帧联合",
    references: "普通参考图", edit: video ? "视频编辑" : "参考图与编辑" };
  const numbers = video ? ["maxImages", "minSeconds", "maxSeconds"] as const : ["maxImages", "maxN"] as const;
  const limits = { maxImages: "参考图上限", minSeconds: "最短秒数", maxSeconds: "最长秒数", maxN: "生成张数上限" };
  const lists = video ? ["ratios", "resolutions"] as const : ["ratios", "sizes", "qualities", "resolutions"] as const;
  const params = { ratios: "比例", sizes: "尺寸", qualities: "质量", resolutions: "清晰度" };
  const values = { maxImages: video ? spec?.referenceVideo?.maxImages : spec?.maxRefs,
    maxN: spec?.maxN, minSeconds: spec?.duration?.min, maxSeconds: spec?.duration?.max };
  const status = { text: video ? spec?.textVideo : spec && !spec.editOnly,
    references: spec && !!spec.referenceVideo, first: spec?.firstFrame, last: spec?.firstLastFrames,
    pair: spec?.pairedFrames, edit: video ? spec?.supportsEdit : spec && spec.maxRefs > 0 };
  return (
    <section className="space-y-3 border-t border-line pt-3">
      <h3 className="text-sm font-semibold text-ink">{USE_LABELS[kind]} · {video ? "异步任务" : "同步返回"}</h3>
      <div className="grid grid-cols-2 gap-2">
        <div>接口协议
          <Select title={`${USE_LABELS[kind]}协议`} className={field} value={config.protocol ?? ""}
            onChange={protocol => update({ protocol: protocol || undefined })}
            options={[{ value: "", label: "自动识别" }, ...SUPPORTED_MEDIA_PROTOCOLS.filter(p => p.endsWith(`-${kind}`))
              .map(value => ({ value, label: PROTOCOL_NAMES[value] }))]} />
        </div>
        <div>素材传输
          <Select title="素材传输" className={field} value={config.transport ?? ""}
            onChange={v => update({ transport: (v || undefined) as MediaOverrides["transport"] })}
            options={[{ value: "", label: "自动选择" }, ...Object.entries(TRANSPORT_NAMES).filter(([value]) => kind !== "video" || value !== "url").map(([value, label]) => ({
              value, label, description: value === "url" && video ? "粘贴已有公网图片链接"
                : value === "file" && video ? "OpenAI 兼容视频可直接发送一张本地首帧"
                : ["data-url", "base64"].includes(value) ? "" : "可记录要求，当前版本暂不能提交此类素材",
            }))]} />
        </div>
      </div>
      <p className="rounded-lg bg-canvas p-2.5 text-[11px] leading-5">
        {source} · {spec ? PROTOCOL_NAMES[spec.protocol] : "待配置"}
        {(spec?.transport || settings.transport) && ` · ${TRANSPORT_NAMES[(spec?.transport ?? settings.transport)!]}`}
        {reason && <span className="block text-amber-700 dark:text-amber-300">{reason}</span>}
        {video && <span className="block">普通参考图与首尾帧互斥。联合控制需要同时支持首帧和尾帧。</span>}
      </p>
      <div className="grid grid-cols-2 gap-2">
        {flags.map(key => {
          const active = status[key] ?? (settings[key] === "on" ? true : settings[key] === "off" ? false : undefined);
          return <div key={key}>{titles[key]}{config[key] ? " · 手动" : model.declared?.[kind]?.[key] ? " · 声明" : ""}
            <Select title={titles[key]} className={field} value={config[key] ?? "auto"}
              onChange={v => update({ [key]: v === "auto" ? undefined : v })}
              options={CAPABILITY_SETTING_OPTIONS.map(o => o.value === "auto" && active !== undefined
                ? { ...o, label: `自动 · ${active ? "开" : "关"}` } : o)} />
          </div>;
        })}
      </div>
      <div className="grid grid-cols-2 gap-2">
        {numbers.map(key => <label key={key}>{limits[key]}
          <input className={field} type="number" inputMode="numeric" min={1} max={key.endsWith("Seconds") ? 3600 : 100}
            placeholder={String(values[key] ?? settings[key] ?? "自动")} value={config[key] ?? ""}
            onChange={event => update({ [key]: event.target.value === "" ? undefined : Number(event.target.value) })} />
        </label>)}
      </div>
      <p className="text-[11px] text-faint">参数留空使用默认值，多项用逗号分隔。{!video && "同时填写比例和尺寸时，请一一对应。"}</p>
      {lists.map(key => <label className="block" key={key}>{params[key]}
        <input className={field} defaultValue={config[key]?.join(", ") ?? ""} placeholder={(spec?.[key] ?? settings[key])?.join(", ") || "自动"}
          onChange={event => update({ [key]: event.target.value.split(/[,，、]/).map(x => x.trim()).filter(Boolean) })} />
      </label>)}
    </section>
  );
}

function Editor({ baseUrl, initial, close, save }: {
  baseUrl: string; initial: ModelOption; close: () => void; save: (model: ModelOption) => void;
}) {
  const [model, setModel] = useState(initial);
  const [reset, setReset] = useState(0);
  const { uses: active, source } = identifyModel(baseUrl, model);
  const routing = model.routing ?? {};
  const caps = resolveModelCapabilities(model.id, model.label, chatCapabilities(model));
  const invalidNumber = [routing.image, routing.video].some(opts => opts && Object.entries(opts).some(([k,v]) =>
    typeof v === "number" && (!Number.isInteger(v) || v < 1 || v > (k.endsWith("Seconds") ? 3600 : 100))));
  function toggle(use: ModelUse) {
    const next = active.includes(use) ? active.filter(v => v !== use) : [...active, use];
    setModel({ ...model, routing: { ...routing, uses: next } });
  }
  return <Modal open title="模型能力配置" onClose={close}>
    <div className="space-y-4 px-4 py-3 text-xs leading-6 text-muted">
      <div className="break-all text-sm font-semibold text-ink">{model.id}</div>
      <div>
        <div className="flex items-center justify-between"><span>用途 · {source} · 可多选</span>
          <button type="button" className="text-accent" onClick={() => setModel({ ...model, routing: { ...routing, uses: undefined } })}>自动识别</button>
        </div>
        <div className="mt-1 flex flex-wrap gap-1.5">{uses.map(({ value, label }) =>
          <button type="button" className={chip} key={value} aria-pressed={active.includes(value)} onClick={() => toggle(value)}>{label}</button>)}</div>
        {!active.length && <p>请选择用途，或恢复自动识别。</p>}
        {model.verified?.uses?.length ? <p className="text-faint">曾成功调用 · {model.verified.uses.map(u => USE_LABELS[u]).join(" / ")}（不代表全部参数可用）</p> : null}
        {model.declared?.endpoints?.length ? <p className="mt-1 break-all text-faint">接口声明 · {model.declared.endpoints.join(" / ")}</p> : null}
      </div>
      {active.includes("chat") && <section className="space-y-2 border-t border-line pt-3">
        <h3 className="text-sm font-semibold text-ink">对话 · 流式回复</h3>
        <Select title="对话协议" className={field} value={routing.chat ?? ""}
          onChange={v => setModel({ ...model, routing: { ...routing, chat: (v || undefined) as ProviderApiStyle | undefined } })}
          options={[{ value: "", label: "自动 · 服务商默认" }, ...chatTypes]} />
        {(Object.keys(labels) as (keyof ModelCapabilities)[]).map(key => <div className="grid grid-cols-2 items-center gap-2" key={key}>
          <span>{labels[key]} · {model.capabilities?.[key] ? "手动" : model.declared?.capabilities?.[key] ? "声明" : "推断"}</span>
          <Select title={labels[key]} className={field} value={model.capabilities?.[key] ?? "auto"}
            onChange={v => setModel({ ...model, capabilities: { ...model.capabilities, [key]: v === "auto" ? undefined : v } })}
            options={CAPABILITY_SETTING_OPTIONS.map(o => o.value === "auto" ? { ...o, label: `自动 · ${caps[key] ? "开" : "关"}` } : o)} />
        </div>)}
      </section>}
      {(["image", "video"] as const).map(kind => active.includes(kind) ?
        <MediaFields key={`${reset}-${kind}`} kind={kind} model={model} baseUrl={baseUrl}
          onChange={opts => setModel({ ...model, routing: { ...routing, [kind]: opts } })} /> : null)}
      <p className="text-[11px] leading-5 text-muted">手动设置仅用于当前渠道。应用后还需保存服务商。协议未适配时保留设置并暂停调用。</p>
      {invalidNumber && <p role="alert" className="text-danger">数量需为 1–100 的整数，时长需为 1–3600 的整数。</p>}
      <div className="sticky bottom-0 flex justify-between gap-2 border-t border-line bg-surface py-3">
        <button type="button" className="text-muted" onClick={() => { setModel({ ...model, routing: undefined, capabilities: undefined }); setReset(v => v + 1); }}>恢复自动</button>
        <button type="button" className={action} disabled={invalidNumber || routing.uses?.length === 0}
          onClick={() => save({ ...model, routing: sanitizeRouting(routing) })}>应用并勾选</button>
      </div>
    </div>
  </Modal>;
}

interface Props {
  baseUrl: string;
  entries: ModelOption[];
  selected: Set<string>;
  onSelect: (ids: Set<string>) => void;
  onUpdate: (items: ModelOption[]) => void;
}

export function ModelManager({ baseUrl, entries, selected, onSelect, onUpdate }: Props) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [editing, setEditing] = useState<ModelOption | null>(null);
  const [limit, setLimit] = useState(40);
  const visible = entries.filter(model => `${model.id} ${model.label}`.toLowerCase().includes(query.trim().toLowerCase()))
    .map(model => {
      const info = identifyModel(baseUrl, model);
      const problems = info.uses.flatMap(kind => {
        if (kind !== "image" && kind !== "video") return [];
        const route = resolveMediaRoute(baseUrl, model, kind);
        return route.reason ? [`${USE_LABELS[kind]} · ${route.reason}`] : [];
      });
      if (!info.uses.length) problems.push("未识别用途，请手动配置");
      return { model, ...info, problems };
    });
  const rows = visible.filter(row => filter === "all" || row.uses.some(k => k === filter)
    || (filter === "pending" && row.problems.length) || (filter === "selected" && selected.has(row.model.id)));
  const checked = rows.filter(row => selected.has(row.model.id));
  function change(ids: string[], add: boolean) {
    const next = new Set(selected);
    for (const id of ids) { if (add) next.add(id); else next.delete(id); }
    onSelect(next);
  }
  return <section className="min-w-0 space-y-2 rounded-xl border border-line bg-canvas/60 p-3 text-xs text-muted">
    <div className="flex items-center justify-between"><h4 className="font-semibold text-ink">模型管理 · {entries.length}</h4><span>已勾选 {selected.size}</span></div>
    <input className={field} aria-label="搜索模型 ID" placeholder="搜索模型 ID 或名称" value={query} onChange={e => { setQuery(e.target.value); setLimit(40); }} />
    <div className="flex flex-wrap gap-1.5">
      {[{ value: "all", label: "全部" }, ...uses, { value: "pending", label: "待配置" }, { value: "selected", label: "已勾选" }].map(o =>
        <button type="button" key={o.value} className={chip} aria-pressed={filter === o.value} onClick={() => { setFilter(o.value); setLimit(40); }}>{o.label}</button>)}
    </div>
    <div className="flex items-center gap-3 py-1">
      <button type="button" className="text-accent" onClick={() => change(rows.map(r => r.model.id), true)}>全选筛选结果</button>
      <button type="button" onClick={() => change(rows.map(r => r.model.id), false)}>取消勾选</button>
      <span className="ml-auto">{checked.length} / {rows.length}</span>
    </div>
    {checked.length > 0 && <Select className={field} title="批量设置筛选范围内已勾选模型的用途" value="" placeholder={`批量设置用途 · ${checked.length} 个`}
      options={[{ value: "auto", label: "恢复自动用途" }, ...uses.map(o => ({ ...o, label: `仅${o.label}` }))]}
      onChange={v => onUpdate(checked.map(({ model }) => ({ ...model, routing: { ...model.routing, uses: v === "auto" ? undefined : [v as ModelUse] } })))} />}
    <div className="max-h-80 divide-y divide-line overflow-y-auto rounded-lg border border-line bg-surface">
      {!rows.length && <p className="p-4 text-center">没有匹配的模型</p>}
      {rows.slice(0, limit).map(({ model, uses: active, source, problems }) =>
        <div key={model.id} className="flex items-center gap-2 px-2 py-2.5">
          <label className="flex min-w-0 flex-1 items-center gap-2">
            <input type="checkbox" className="h-4 w-4 shrink-0 accent-accent" aria-label={model.id}
              checked={selected.has(model.id)} onChange={e => change([model.id], e.target.checked)} />
            <span className="min-w-0 break-all leading-5">
              <span className="block font-medium text-ink">{model.id}</span>
              <span className="block text-[11px]">{active.map(k => USE_LABELS[k]).join(" / ") || "待配置"} · {source}</span>
              {problems.map(text => <span key={text} className="block text-[11px] text-amber-700 dark:text-amber-300">{text}</span>)}
            </span>
          </label>
          <button type="button" className="shrink-0 rounded-lg bg-accent-soft px-2 py-2 text-accent" aria-label={`配置 ${model.id}`} onClick={() => setEditing(model)}>配置</button>
        </div>)}
      {rows.length > limit && <button type="button" className="w-full py-3 text-accent" onClick={() => setLimit(n => n + 40)}>加载更多 · 剩余 {rows.length - limit}</button>}
    </div>
    <p className="text-[11px] leading-5">勾选后直接保存。待配置的模型会保留，语音与其他用途不进入三种生成模式。</p>
    {editing && <Editor initial={editing} baseUrl={baseUrl} close={() => setEditing(null)} save={model => {
      onUpdate([model]); change([model.id], true); setEditing(null);
    }} />}
  </section>;
}
