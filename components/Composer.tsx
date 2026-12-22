"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import {
  Camera,
  FolderOpen,
  FileSpreadsheet,
  FileText,
  ImageIcon,
  ListChecks,
  LoaderCircle,
  Music,
  Plus,
  Presentation,
  Send,
  Sparkles,
  Square,
  Video,
  X,
} from "lucide-react";
import { clsx } from "clsx";

import { useBackHandler } from "@/lib/client/back";
import type { ChatFile } from "@/lib/types";

interface ComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  onStop: () => void;
  disabled: boolean;
  activeGenerating: boolean;
  blockedByOther: boolean;
  otherConversationTitle?: string | null;
  onViewGenerating: () => void;
  attachments: ChatFile[];
  uploadingAttachments: number;
  attachmentError: string;
  onAddAttachments: (files: FileList | null) => void;
  onPickAttachments?: (kind?: "files" | "images" | "camera") => void;
  onRemoveAttachment: (fileId: string) => void;
  modelSelector?: ReactNode;
  onPickSkills?: () => void;
  selectedSkillCount?: number;
  skillsDisabled?: boolean;
  planArmed?: boolean;
  planBusy?: boolean;
  onTogglePlan?: () => void;
}

const ATTACHMENT_ACCEPT =
  "image/*,audio/*,video/*,.pdf,.docx,.xlsx,.pptx,.txt,.md,.markdown,.csv,.json";
const ROUND_ACTION = "grid h-9 w-9 shrink-0 place-items-center rounded-full";

function attachmentIcon(file: ChatFile) {
  const mime = file.mime;
  if (mime.startsWith("image/")) return <ImageIcon className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />;
  if (mime.startsWith("audio/")) return <Music className="h-4 w-4 shrink-0 text-fuchsia-600" aria-hidden="true" />;
  if (mime.startsWith("video/")) return <Video className="h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />;
  const extension = file.name.split(".").pop()?.toLowerCase() || "";
  if (["xlsx", "xls", "csv"].includes(extension)) {
    return <FileSpreadsheet className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />;
  }
  if (["pptx", "ppt"].includes(extension)) {
    return <Presentation className="h-4 w-4 shrink-0 text-orange-600" aria-hidden="true" />;
  }
  return <FileText className="h-4 w-4 shrink-0 text-sky-600" aria-hidden="true" />;
}

export function Composer({
  value,
  onChange,
  onSend,
  onStop,
  disabled,
  activeGenerating,
  blockedByOther,
  otherConversationTitle,
  onViewGenerating,
  attachments,
  uploadingAttachments,
  attachmentError,
  onAddAttachments,
  onPickAttachments,
  onRemoveAttachment,
  modelSelector,
  onPickSkills,
  selectedSkillCount = 0,
  skillsDisabled,
  planArmed,
  planBusy,
  onTogglePlan,
}: ComposerProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const attachmentInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const attachmentMenuRef = useRef<HTMLDivElement>(null);
  const [attachmentMenuOpen, setAttachmentMenuOpen] = useState(false);
  const canSend =
    (Boolean(value.trim()) || attachments.length > 0) &&
    !disabled &&
    !planBusy &&
    !blockedByOther &&
    uploadingAttachments === 0;
  const canAttach = !disabled && !activeGenerating && !blockedByOther && !planBusy;
  const canPickSkills = Boolean(onPickSkills && !skillsDisabled && !planBusy);
  const canTogglePlan = Boolean(onTogglePlan && !activeGenerating && !blockedByOther && !planBusy);
  const canOpenMenu = canAttach || canPickSkills || canTogglePlan;
  useBackHandler(() => setAttachmentMenuOpen(false), attachmentMenuOpen);

  useEffect(() => {
    if (!attachmentMenuOpen) return;
    if (!canOpenMenu) {
      setAttachmentMenuOpen(false);
      return;
    }
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (attachmentMenuRef.current && !attachmentMenuRef.current.contains(target)) {
        setAttachmentMenuOpen(false);
      }
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") setAttachmentMenuOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [attachmentMenuOpen, canOpenMenu]);

  useEffect(() => {
    const element = textareaRef.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${Math.min(Math.max(element.scrollHeight, 52), 208)}px`;
  }, [value]);

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // Do not send while an IME composer is active (important for Chinese).
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      if (canSend) onSend();
    }
  }

  function chooseAttachment(kind: "files" | "images" | "camera") {
    setAttachmentMenuOpen(false);
    if (onPickAttachments) {
      onPickAttachments(kind);
      return;
    }
    if (kind === "images") imageInputRef.current?.click();
    else if (kind === "camera") cameraInputRef.current?.click();
    else attachmentInputRef.current?.click();
  }

  return (
    <div className="shrink-0 border-t border-line/70 bg-canvas/85 px-4 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 backdrop-blur supports-[backdrop-filter]:bg-canvas/70 sm:px-6">
      <div className="mx-auto w-full max-w-3xl">
        {attachmentError ? (
          <div
            role="alert"
            className="mb-2 flex items-start gap-2 rounded-xl border border-danger/25 bg-danger/[0.05] px-3 py-2 text-xs leading-5 text-danger"
          >
            <span>{attachmentError}</span>
          </div>
        ) : null}
        {blockedByOther && (
          <div className="mb-2 flex items-center justify-between gap-3 rounded-xl border border-line bg-surface/80 px-3 py-2 text-xs text-muted">
            <span className="min-w-0 truncate">
              另一个对话正在生成
              {otherConversationTitle ? `：${otherConversationTitle}` : "…"}
            </span>
            <button
              type="button"
              onClick={onViewGenerating}
              className="shrink-0 rounded-lg px-2 py-1 font-medium text-accent transition hover:bg-accent-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              查看
            </button>
          </div>
        )}
        <div className="rounded-3xl border border-line bg-surface shadow-lift transition focus-within:border-accent/50 focus-within:shadow-[0_0_0_3px_rgb(var(--accent)/0.08)]">
          <input
            ref={attachmentInputRef}
            id="lume-attachment-input"
            type="file"
            multiple
            accept={ATTACHMENT_ACCEPT}
            className="hidden"
            onChange={(event) => {
              const files = event.currentTarget.files;
              onAddAttachments(files);
              event.currentTarget.value = "";
            }}
          />
          <input
            ref={imageInputRef}
            id="lume-image-input"
            type="file"
            multiple
            accept="image/*"
            className="hidden"
            onChange={(event) => {
              const files = event.currentTarget.files;
              onAddAttachments(files);
              event.currentTarget.value = "";
            }}
          />
          <input
            ref={cameraInputRef}
            id="lume-camera-input"
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(event) => {
              const files = event.currentTarget.files;
              onAddAttachments(files);
              event.currentTarget.value = "";
            }}
          />
          {attachments.length > 0 || uploadingAttachments > 0 ? (
            <div className="flex flex-wrap items-center gap-2 border-b border-line/60 px-3.5 py-2.5 sm:px-4">
              {attachments.map((file) => (
                <span
                  key={file.id}
                  data-lume-attachment={file.id}
                  className="relative inline-flex max-w-[12rem] items-center gap-2 rounded-xl border border-line bg-canvas py-1.5 pl-2 pr-7 text-[11px] text-ink"
                  title={file.name}
                >
                  {file.mime.startsWith("image/") ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={file.url}
                      alt={file.name}
                      className="h-9 w-9 shrink-0 rounded-lg object-cover"
                    />
                  ) : (
                    attachmentIcon(file)
                  )}
                  <span className="min-w-0 truncate">{file.name}</span>
                  <button
                    type="button"
                    onClick={() => onRemoveAttachment(file.id)}
                    disabled={!canAttach}
                    aria-label={`移除附件 ${file.name}`}
                    className="absolute right-1.5 top-1/2 grid h-5 w-5 -translate-y-1/2 place-items-center rounded-full text-muted transition hover:bg-black/5 hover:text-danger disabled:cursor-not-allowed disabled:opacity-50 dark:hover:bg-white/[0.08]"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                </span>
              ))}
              {uploadingAttachments > 0 ? (
                <span className="inline-flex items-center gap-1.5 px-1 text-[11px] text-muted">
                  <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  正在上传 {uploadingAttachments} 个附件…
                </span>
              ) : null}
              {attachments.some((file) => file.mime.startsWith("image/") || file.mime.startsWith("video/")) ? (
                <span className="w-full text-[10px] leading-4 text-faint">
                  图片会优先直接交给支持视觉的当前对话模型，否则自动用已配置的视觉模型解析；视频会抽取音轨和关键帧，音轨最多转写前 5 分钟。
                </span>
              ) : null}
            </div>
          ) : null}
          {planArmed && !planBusy && <div className="px-4 pt-2">
            <button type="button" className="rounded-full bg-accent-soft px-2.5 py-1 text-xs text-accent focus-visible:ring-2 focus-visible:ring-accent"
              onClick={onTogglePlan} aria-label="关闭本次计划模式">计划模式 · 仅本次任务 ×</button>
          </div>}
          <label htmlFor="lume-composer" className="sr-only">
            输入消息
          </label>
          <textarea
            id="lume-composer"
            ref={textareaRef}
            value={value}
            rows={1}
            readOnly={planBusy}
            placeholder={
              planBusy ? "正在处理本次计划任务…"
                : planArmed ? "描述本次要完成的任务…"
                : activeGenerating
                ? "正在生成回复，输入可插话…"
                : blockedByOther
                  ? "当前有另一个对话正在生成…"
                  : uploadingAttachments > 0
                    ? "正在上传附件…"
                    : "给 Lume 发消息，或添加附件…"
            }
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={handleKeyDown}
            className="max-h-52 min-h-[52px] w-full resize-none bg-transparent px-4 pb-2 pt-3.5 text-[15px] leading-7 text-ink placeholder:text-faint focus:outline-none sm:px-5"
            aria-label="输入消息"
          />
          <div className="flex items-center justify-between gap-2 px-3 pb-2.5 sm:px-4">
              <div ref={attachmentMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setAttachmentMenuOpen((open) => !open)}
                  disabled={!canOpenMenu}
                  aria-label="添加附件或选择技能"
                  aria-controls={attachmentMenuOpen ? "lume-composer-actions" : undefined}
                  aria-expanded={attachmentMenuOpen}
                  title="添加附件或选择技能"
                  className={clsx(
                    ROUND_ACTION,
                    "relative border border-line transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50",
                    attachmentMenuOpen
                      ? "bg-accent-soft text-accent"
                      : "text-muted hover:bg-black/5 hover:text-ink dark:hover:bg-white/[0.08]",
                  )}
                >
                  <Plus className="h-4.5 w-4.5" aria-hidden="true" />
                  {selectedSkillCount > 0 ? (
                    <span aria-hidden="true" className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-accent" />
                  ) : null}
                </button>
                {attachmentMenuOpen ? (
                  <div
                    id="lume-composer-actions"
                    role="group"
                    aria-label="输入栏操作"
                    className="absolute bottom-full left-0 z-50 mb-2 max-h-[55dvh] w-56 overflow-y-auto rounded-2xl border border-line bg-surface p-1.5 shadow-lift"
                  >
                    <AttachmentMenuItem
                      icon={<ImageIcon className="h-4 w-4 text-accent" aria-hidden="true" />}
                      title="图片"
                      subtitle="从相册选择图片"
                      disabled={!canAttach}
                      onClick={() => chooseAttachment("images")}
                    />
                    <AttachmentMenuItem
                      icon={<FolderOpen className="h-4 w-4 text-emerald-600" aria-hidden="true" />}
                      title="文件"
                      subtitle="文档、表格、音频或视频"
                      disabled={!canAttach}
                      onClick={() => chooseAttachment("files")}
                    />
                    <AttachmentMenuItem
                      icon={<Camera className="h-4 w-4 text-rose-500" aria-hidden="true" />}
                      title="拍照"
                      subtitle="使用相机拍摄一张图片"
                      disabled={!canAttach}
                      onClick={() => chooseAttachment("camera")}
                    />
                    {onTogglePlan && <AttachmentMenuItem
                      icon={<ListChecks className="h-4 w-4 text-accent" aria-hidden="true" />}
                      title={planArmed ? "关闭计划模式" : "计划模式"}
                      subtitle="先确认整份计划，再按步骤执行"
                      disabled={!canTogglePlan}
                      onClick={() => { setAttachmentMenuOpen(false); onTogglePlan(); }}
                    />}
                    {onPickSkills ? (
                      <AttachmentMenuItem
                        icon={<Sparkles className="h-4 w-4 text-accent" aria-hidden="true" />}
                        title={selectedSkillCount ? `技能（已选 ${selectedSkillCount} 个）` : "技能"}
                        subtitle="选择当前对话使用的技能"
                        disabled={!canPickSkills}
                        onClick={() => {
                          setAttachmentMenuOpen(false);
                          onPickSkills();
                        }}
                      />
                    ) : null}
                  </div>
                ) : null}
              </div>
            {modelSelector ? (
              <div className="flex min-w-0 flex-1 items-center justify-center gap-1">
                {modelSelector}
              </div>
            ) : (
              <span className="hidden truncate text-[11px] text-faint sm:inline">
                Enter 发送 · Shift + Enter 换行
              </span>
            )}
            <div className="flex shrink-0 items-center gap-2">
              {activeGenerating && !planBusy ? (
                <>
                  <button
                    type="button"
                    onClick={onStop}
                    aria-label="停止生成"
                    className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-sm font-medium text-ink transition hover:border-danger/40 hover:bg-danger/[0.06] hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger"
                  >
                    <Square className="h-3.5 w-3.5" fill="currentColor" aria-hidden="true" />
                    <span className="hidden sm:inline">停止</span>
                  </button>
                  <button
                    type="button"
                    onClick={onSend}
                    disabled={!canSend}
                    aria-label="插话"
                    title="打断当前回复并发送这条消息"
                    className={clsx(
                      ROUND_ACTION,
                      "transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface",
                      canSend
                        ? "bg-accent text-white shadow-sm hover:brightness-110"
                        : "cursor-not-allowed bg-accent/15 text-accent/50",
                    )}
                  >
                    <Send className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={onSend}
                  disabled={!canSend}
                  aria-label={planArmed ? "拟定任务计划" : "发送消息"}
                  title={planArmed ? "拟定任务计划" : "发送消息"}
                  className={clsx(
                    ROUND_ACTION,
                    "transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface",
                    canSend
                      ? "bg-accent text-white shadow-sm hover:brightness-110"
                      : "cursor-not-allowed bg-accent/15 text-accent/50",
                  )}
                >
                  <Send className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function AttachmentMenuItem({
  icon,
  title,
  subtitle,
  onClick,
  disabled,
}: {
  icon: ReactNode;
  title: string;
  subtitle: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50"
    >
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-canvas">{icon}</span>
      <span className="min-w-0">
        <span className="block text-[12.5px] font-medium text-ink">{title}</span>
        <span className="mt-0.5 block truncate text-[11px] text-faint">{subtitle}</span>
      </span>
    </button>
  );
}
