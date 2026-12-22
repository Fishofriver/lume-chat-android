"use client";

import { useState } from "react";
import { Check, Pencil, Plus, Sparkles, Trash2, X } from "lucide-react";

import { FullScreenPage } from "@/components/FullScreenPage";
import { useConfirmation } from "@/components/ConfirmDialog";
import { Select } from "@/components/Select";
import { newId } from "@/lib/client/storage";
import { SKILL_PLUGIN_OPTIONS } from "@/lib/client/skills";
import type { ModelsResponse, Skill } from "@/lib/types";

interface SkillsPageProps {
  skills: Skill[];
  modelsInfo: ModelsResponse | null;
  onChange: (skills: Skill[]) => void;
  onClose: () => void;
  zIndex?: number;
}

interface SkillDraft {
  id?: string;
  name: string;
  description: string;
  prompt: string;
  keywords: string;
  providerId: string;
  model: string;
  requiredPlugins: string[];
  enabled: boolean;
}

function emptyDraft(): SkillDraft {
  return {
    name: "",
    description: "",
    prompt: "",
    keywords: "",
    providerId: "",
    model: "",
    requiredPlugins: [],
    enabled: true,
  };
}

function draftFromSkill(skill: Skill): SkillDraft {
  return {
    id: skill.id,
    name: skill.name,
    description: skill.description,
    prompt: skill.prompt,
    keywords: skill.keywords.join("，"),
    providerId: skill.defaultProviderId ?? "",
    model: skill.defaultModel ?? "",
    requiredPlugins: [...(skill.requiredPlugins ?? [])],
    enabled: skill.enabled,
  };
}

export function SkillsPage({
  skills,
  modelsInfo,
  onChange,
  onClose,
  zIndex,
}: SkillsPageProps) {
  const { ask, dialog } = useConfirmation();
  const [draft, setDraft] = useState<SkillDraft | null>(null);
  const [error, setError] = useState("");

  function startCreate() {
    setError("");
    setDraft(emptyDraft());
  }

  function startEdit(skill: Skill) {
    setError("");
    setDraft(draftFromSkill(skill));
  }

  function toggleSkill(skill: Skill) {
    onChange(
      skills.map((item) =>
        item.id === skill.id ? { ...item, enabled: !item.enabled, updatedAt: Date.now() } : item,
      ),
    );
  }

  function removeSkill(skill: Skill) {
    ask({
      title: "删除技能",
      description: `确定删除技能「${skill.name}」吗？`,
      onConfirm: () => {
        onChange(skills.filter(item => item.id !== skill.id));
        setDraft(current => current?.id === skill.id ? null : current);
      },
    });
  }

  function saveDraft() {
    if (!draft) return;
    const name = draft.name.trim();
    const prompt = draft.prompt.trim();
    if (!name) {
      setError("请填写技能名称。");
      return;
    }
    if (!prompt) {
      setError("请填写技能提示词。");
      return;
    }
    if (name.startsWith("/") || /\s/.test(name)) {
      setError("技能名称不能包含空格，也不需要写开头的 /。");
      return;
    }
    const duplicate = skills.some(
      (skill) => skill.id !== draft.id && skill.name.toLowerCase() === name.toLowerCase(),
    );
    if (duplicate) {
      setError("已存在同名技能。");
      return;
    }
    const keywords = Array.from(
      new Set(
        draft.keywords
          .split(/[,，、\n]/)
          .map((item) => item.trim())
          .filter(Boolean),
      ),
    ).slice(0, 20);
    const now = Date.now();
    const next: Skill = {
      id: draft.id ?? newId(),
      name: name.slice(0, 40),
      description: draft.description.trim().slice(0, 200),
      prompt: prompt.slice(0, 8000),
      keywords,
      ...(draft.providerId && draft.model
        ? { defaultProviderId: draft.providerId, defaultModel: draft.model }
        : {}),
      ...(draft.requiredPlugins.length > 0 ? { requiredPlugins: draft.requiredPlugins } : {}),
      ...(draft.id
        ? skills.find((skill) => skill.id === draft.id)?.builtin
          ? { builtin: true }
          : {}
        : {}),
      enabled: draft.enabled,
      createdAt: draft.id
        ? (skills.find((skill) => skill.id === draft.id)?.createdAt ?? now)
        : now,
      updatedAt: now,
    };
    onChange(
      draft.id ? skills.map((skill) => (skill.id === draft.id ? next : skill)) : [next, ...skills],
    );
    setDraft(null);
    setError("");
  }

  const providers = modelsInfo?.providers ?? [];

  return (
    <FullScreenPage
      title="技能"
      onClose={onClose}
      zIndex={zIndex}
      right={
        <button
          type="button"
          onClick={startCreate}
          className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-accent px-3 text-xs font-medium text-white shadow-sm transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          新建技能
        </button>
      }
    >
      <div className="mx-auto w-full max-w-2xl px-4 py-5">
        <div className="mb-4 rounded-2xl border border-line/70 bg-surface/70 px-4 py-3 text-xs leading-5 text-muted">
          技能会附加一段提示词。在消息开头输入 <code className="rounded bg-black/[0.05] px-1 py-0.5 dark:bg-white/[0.08]">/技能名</code> 可显式触发；消息包含技能关键词时也会自动附加。可在技能中指定默认模型。
        </div>

        {draft ? (
          <section className="mb-4 space-y-3 rounded-2xl border border-accent/40 bg-surface p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-ink">
                {draft.id ? "编辑技能" : "新建技能"}
              </h2>
              <button
                type="button"
                onClick={() => {
                  setDraft(null);
                  setError("");
                }}
                aria-label="取消编辑技能"
                className="grid h-8 w-8 place-items-center rounded-lg text-muted transition hover:bg-black/5 hover:text-ink dark:hover:bg-white/10"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <label className="block text-xs font-medium text-muted">
              技能名称
              <input
                value={draft.name}
                onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                maxLength={40}
                placeholder="例如：翻译、代码审查"
                className="mt-1.5 w-full rounded-xl border border-line bg-canvas px-3 py-2.5 text-sm text-ink outline-none focus:border-accent/60 focus:ring-2 focus:ring-accent/15"
              />
            </label>
            <label className="block text-xs font-medium text-muted">
              简介（可选）
              <input
                value={draft.description}
                onChange={(event) => setDraft({ ...draft, description: event.target.value })}
                maxLength={200}
                className="mt-1.5 w-full rounded-xl border border-line bg-canvas px-3 py-2.5 text-sm text-ink outline-none focus:border-accent/60 focus:ring-2 focus:ring-accent/15"
              />
            </label>
            <label className="block text-xs font-medium text-muted">
              技能提示词
              <textarea
                value={draft.prompt}
                onChange={(event) => setDraft({ ...draft, prompt: event.target.value })}
                rows={5}
                maxLength={8000}
                placeholder="描述这个技能应该怎样完成任务、输出什么格式…"
                className="mt-1.5 w-full resize-y rounded-xl border border-line bg-canvas px-3 py-2.5 text-sm leading-6 text-ink outline-none focus:border-accent/60 focus:ring-2 focus:ring-accent/15"
              />
            </label>
            <label className="block text-xs font-medium text-muted">
              触发关键词（可选，用逗号分隔）
              <input
                value={draft.keywords}
                onChange={(event) => setDraft({ ...draft, keywords: event.target.value })}
                placeholder="例如：翻译，译成，英文"
                className="mt-1.5 w-full rounded-xl border border-line bg-canvas px-3 py-2.5 text-sm text-ink outline-none focus:border-accent/60 focus:ring-2 focus:ring-accent/15"
              />
            </label>
            <label className="block text-xs font-medium text-muted">
              默认模型（可选）
              <Select
                value={draft.providerId && draft.model ? `${draft.providerId}\n${draft.model}` : ""}
                onChange={(value) => {
                  if (!value) {
                    setDraft({ ...draft, providerId: "", model: "" });
                    return;
                  }
                  const [providerId, ...rest] = value.split("\n");
                  setDraft({ ...draft, providerId, model: rest.join("\n") });
                }}
                options={[
                  { value: "", label: "使用当前对话模型" },
                  ...providers.flatMap((provider) =>
                    provider.models.map((model) => ({
                      value: `${provider.id}\n${model.id}`,
                      label: model.label,
                      group: provider.name,
                    })),
                  ),
                ]}
                title="默认模型"
                className="mt-1.5 h-10 px-3 text-sm font-normal tracking-normal"
              />
            </label>
            <div className="text-xs font-medium text-muted">
              依赖插件（可选）
              <div className="mt-1.5 space-y-1.5">
                {SKILL_PLUGIN_OPTIONS.map((plugin) => {
                  const checked = draft.requiredPlugins.includes(plugin.id);
                  return (
                    <label
                      key={plugin.id}
                      className="flex items-center gap-2 rounded-xl border border-line bg-canvas px-3 py-2 text-xs text-ink"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(event) =>
                          setDraft({
                            ...draft,
                            requiredPlugins: event.target.checked
                              ? Array.from(new Set([...draft.requiredPlugins, plugin.id]))
                              : draft.requiredPlugins.filter((id) => id !== plugin.id),
                          })
                        }
                        className="h-4 w-4 rounded border-line accent-[rgb(var(--accent))]"
                      />
                      {plugin.label}
                    </label>
                  );
                })}
              </div>
              <p className="mt-1.5 text-[11px] leading-4 text-faint">
                仅声明所需能力；插件能力将在后续阶段接入，当前不影响技能提示词触发。
              </p>
            </div>
            <label className="flex items-center gap-2 text-xs font-medium text-muted">
              <input
                type="checkbox"
                checked={draft.enabled}
                onChange={(event) => setDraft({ ...draft, enabled: event.target.checked })}
                className="h-4 w-4 rounded border-line accent-[rgb(var(--accent))]"
              />
              启用这个技能
            </label>
            {error ? (
              <div role="alert" className="rounded-xl border border-danger/25 bg-danger/[0.05] px-3 py-2 text-xs text-danger">
                {error}
              </div>
            ) : null}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setDraft(null);
                  setError("");
                }}
                className="h-9 rounded-xl border border-line px-3 text-xs font-medium text-ink transition hover:bg-black/[0.04] dark:hover:bg-white/[0.06]"
              >
                取消
              </button>
              <button
                type="button"
                onClick={saveDraft}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-accent px-3.5 text-xs font-medium text-white shadow-sm transition hover:brightness-110"
              >
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                保存技能
              </button>
            </div>
          </section>
        ) : null}

        {skills.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-line px-4 py-10 text-center">
            <Sparkles className="mx-auto h-6 w-6 text-faint" aria-hidden="true" />
            <p className="mt-2 text-sm text-muted">还没有技能。</p>
            <p className="mt-1 text-xs text-faint">点击右上角「新建技能」创建第一个技能。</p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {skills.map((skill) => (
              <section
                key={skill.id}
                className="rounded-2xl border border-line/70 bg-surface px-4 py-3.5 shadow-sm"
              >
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-sm font-semibold text-ink">{skill.name}</h2>
                      {skill.builtin ? (
                        <span className="rounded-full bg-accent/10 px-2 py-0.5 text-[10px] text-accent">
                          内置
                        </span>
                      ) : null}
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] ${
                          skill.enabled
                            ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                            : "bg-black/[0.05] text-muted dark:bg-white/[0.08]"
                        }`}
                      >
                        {skill.enabled ? "已启用" : "已停用"}
                      </span>
                    </div>
                    {skill.description ? (
                      <p className="mt-1 text-xs leading-5 text-muted">{skill.description}</p>
                    ) : null}
                    {skill.keywords.length > 0 ? (
                      <p className="mt-1.5 text-[11px] leading-4 text-faint">
                        关键词：{skill.keywords.join("、")}
                      </p>
                    ) : null}
                    {skill.defaultModel ? (
                      <p className="mt-0.5 text-[11px] leading-4 text-faint">
                        默认模型：{skill.defaultModel}
                      </p>
                    ) : null}
                    {skill.requiredPlugins && skill.requiredPlugins.length > 0 ? (
                      <p className="mt-0.5 text-[11px] leading-4 text-faint">
                        依赖插件：
                        {skill.requiredPlugins
                          .map(
                            (id) =>
                              SKILL_PLUGIN_OPTIONS.find((plugin) => plugin.id === id)?.label ?? id,
                          )
                          .join("、")}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => toggleSkill(skill)}
                      className="h-8 rounded-lg border border-line px-2.5 text-[11px] font-medium text-ink transition hover:bg-black/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:hover:bg-white/[0.06]"
                    >
                      {skill.enabled ? "停用" : "启用"}
                    </button>
                    <button
                      type="button"
                      onClick={() => startEdit(skill)}
                      aria-label={`编辑技能：${skill.name}`}
                      title="编辑"
                      className="grid h-8 w-8 place-items-center rounded-lg text-muted transition hover:bg-black/5 hover:text-ink dark:hover:bg-white/10"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeSkill(skill)}
                      aria-label={`删除技能：${skill.name}`}
                      title="删除"
                      className="grid h-8 w-8 place-items-center rounded-lg text-muted transition hover:bg-danger/10 hover:text-danger dark:hover:bg-danger/10"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </section>
            ))}
          </div>
        )}
      </div>
      {dialog}
    </FullScreenPage>
  );
}
