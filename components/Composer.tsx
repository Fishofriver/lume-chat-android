"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import {
  Camera,
  FolderOpen,
  FileSpreadsheet,
  FileText,
  ImageIcon,
  LoaderCircle,
  Music,
  Paperclip,
  Presentation,
  Send,
  Square,
  Video,
  X,
} from "lucide-react";
import { clsx } from "clsx";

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
  reasoningSelector?: ReactNode;
  skillSelector?: ReactNode;
}

const ATTACHMENT_ACCEPT =
  "image/*,audio/*,video/*,.pdf,.docx,.xlsx,.pptx,.txt,.md,.markdown,.csv,.json";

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
  reasoningSelector,
  skillSelector,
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
    !blockedByOther &&
    uploadingAttachments === 0;
  const canAttach = !disabled && !activeGenerating && !blockedByOther;

  useEffect(() => {
    if (!attachmentMenuOpen) return;
    if (!canAttach) {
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
  }, [attachmentMenuOpen, canAttach]);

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
    <div className="border-t border-line/70 bg-canvas/85 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur supports-[backdrop-filter]:bg-canvas/70 sm:px-6 sm:pb-5">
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
          <label htmlFor="lume-composer" className="sr-only">
            输入消息
          </label>
          <textarea
            id="lume-composer"
            ref={textareaRef}
            value={value}
            rows={1}
            placeholder={
              activeGenerating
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
            <div className="flex shrink-0 items-center gap-1.5">
              <div ref={attachmentMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setAttachmentMenuOpen((open) => !open)}
                  disabled={!canAttach}
                  aria-label="添加附件"
                  aria-haspopup="menu"
                  aria-expanded={attachmentMenuOpen}
                  title="添加图片、文件或拍照"
                  className={clsx(
                    "inline-flex h-8 items-center gap-1.5 rounded-full px-2 text-xs transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50",
                    attachmentMenuOpen
                      ? "bg-accent-soft text-accent"
                      : "text-muted hover:bg-black/5 hover:text-ink dark:hover:bg-white/[0.08]",
                  )}
                >
                  <Paperclip className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">附件</span>
                </button>
                {attachmentMenuOpen ? (
                  <div
                    role="menu"
                    aria-label="添加附件"
                    className="absolute bottom-full left-0 z-50 mb-2 w-56 rounded-2xl border border-line bg-surface p-1.5 shadow-lift"
                  >
                    <AttachmentMenuItem
                      icon={<ImageIcon className="h-4 w-4 text-accent" aria-hidden="true" />}
                      title="图片"
                      subtitle="从相册选择图片"
                      onClick={() => chooseAttachment("images")}
                    />
                    <AttachmentMenuItem
                      icon={<FolderOpen className="h-4 w-4 text-emerald-600" aria-hidden="true" />}
                      title="文件"
                      subtitle="文档、表格、音频或视频"
                      onClick={() => chooseAttachment("files")}
                    />
                    <AttachmentMenuItem
                      icon={<Camera className="h-4 w-4 text-rose-500" aria-hidden="true" />}
                      title="拍照"
                      subtitle="使用相机拍摄一张图片"
                      onClick={() => chooseAttachment("camera")}
                    />
                  </div>
                ) : null}
              </div>
            </div>
            {skillSelector ? <div className="shrink-0">{skillSelector}</div> : null}
            {modelSelector || reasoningSelector ? (
              <div className="flex min-w-0 flex-1 items-center justify-center gap-1">
                {modelSelector ? (
                  <div className="min-w-0 flex-1 sm:max-w-[12rem]">{modelSelector}</div>
                ) : null}
                {reasoningSelector ? (
                  <div className="w-[5.4rem] shrink-0 sm:w-[7rem]">{reasoningSelector}</div>
                ) : null}
              </div>
            ) : (
              <span className="hidden truncate text-[11px] text-faint sm:inline">
                Enter 发送 · Shift + Enter 换行
              </span>
            )}
            <div className="flex shrink-0 items-center gap-2">
              {activeGenerating ? (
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
                      "inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface",
                      canSend
                        ? "bg-accent text-white shadow-sm hover:brightness-110"
                        : "cursor-not-allowed bg-accent/15 text-accent/50",
                    )}
                  >
                    <Send className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">插话</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={onSend}
                  disabled={!canSend}
                  aria-label="发送消息"
                  className={clsx(
                    "inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface",
                    canSend
                      ? "bg-accent text-white shadow-sm hover:brightness-110"
                      : "cursor-not-allowed bg-accent/15 text-accent/50",
                  )}
                >
                  <Send className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">发送</span>
                </button>
              )}
            </div>
          </div>
        </div>
        <p className="mt-2 text-center text-[11px] leading-5 text-faint">
          Lume 可能会出错，请核对重要信息。
        </p>
      </div>
    </div>
  );
}

function AttachmentMenuItem({
  icon,
  title,
  subtitle,
  onClick,
}: {
  icon: ReactNode;
  title: string;
  subtitle: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
    >
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-canvas">{icon}</span>
      <span className="min-w-0">
        <span className="block text-[12.5px] font-medium text-ink">{title}</span>
        <span className="mt-0.5 block truncate text-[11px] text-faint">{subtitle}</span>
      </span>
    </button>
  );
}
