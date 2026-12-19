"use client";

import {
  memo,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Eye,
  FileDown,
  FileSpreadsheet,
  FileText,
  GitBranch,
  Image as ImageIcon,
  LoaderCircle,
  Pencil,
  Play,
  Presentation,
  RotateCcw,
  Sparkles,
  Video as VideoIcon,
  Wrench,
  X,
} from "lucide-react";
import { clsx } from "clsx";
import { Capacitor } from "@capacitor/core";

import { LogoMark } from "@/components/Logo";
import { Markdown } from "@/components/Markdown";
import { useBackHandler } from "@/lib/client/back";
import { LumeFiles } from "@/lib/client/files";
import { fileLibraryItemFromChatFile, type FileLibraryItem } from "@/lib/client/file-library";
import { copyText } from "@/lib/client/storage";
import { describeToolCall, parseToolArguments } from "@/lib/client/tools";
import { ExportPreviewModal } from "@/components/ExportPreviewModal";
import { FilePreviewModal } from "@/components/FilePreviewModal";
import type { ChatFile, ChatMessage, ToolCallRecord } from "@/lib/types";

interface MessageItemProps {
  message: ChatMessage;
  conversationTitle: string;
  canEdit: boolean;
  canRegenerate: boolean;
  busy: boolean;
  onRegenerate: (messageId: string) => void;
  onEditSubmit: (messageId: string, content: string) => void;
  onContinue?: (messageId: string) => void;
  onBranch?: (messageId: string) => void;
  onSummarizeSkill?: (messageId: string) => void;
  summarizingSkill?: boolean;
}

const EXPORT_FORMATS = [
  { format: "txt", label: "文本", ext: ".txt" },
  { format: "md", label: "Markdown", ext: ".md" },
  { format: "docx", label: "Word", ext: ".docx" },
  { format: "xlsx", label: "Excel", ext: ".xlsx" },
  { format: "pptx", label: "PowerPoint", ext: ".pptx" },
  { format: "pdf", label: "PDF", ext: ".pdf" },
  { format: "csv", label: "CSV", ext: ".csv" },
] as const;

type ExportFormat = (typeof EXPORT_FORMATS)[number]["format"];

function formatBytes(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "";
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${Math.round(value / 102.4) / 10} KB`;
  return `${Math.round(value / (1024 * 102.4)) / 10} MB`;
}

function ImagePreviewOverlay({
  src,
  name,
  onClose,
}: {
  src: string;
  name: string;
  onClose: () => void;
}) {
  if (typeof document === "undefined") return null;
  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex flex-col bg-black/95"
      role="dialog"
      aria-modal="true"
      aria-label={name}
      onClick={onClose}
    >
      <div
        className="flex items-center justify-between gap-3 px-4 pb-2 pt-[max(0.75rem,env(safe-area-inset-top))] text-white"
        onClick={(event) => event.stopPropagation()}
      >
        <span className="min-w-0 truncate text-sm">{name}</span>
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭图片预览"
          className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/10 text-white transition hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto p-4">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={src}
          alt={name}
          className="max-h-full max-w-full object-contain"
          onClick={(event) => event.stopPropagation()}
        />
      </div>
    </div>,
    document.body,
  );
}

function fileIcon(file: { name: string; mime: string }) {
  const extension = file.name.split(".").pop()?.toLowerCase() || "";
  if (["xlsx", "xls", "csv"].includes(extension)) {
    return <FileSpreadsheet className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />;
  }
  if (["pptx", "ppt"].includes(extension)) {
    return <Presentation className="h-4 w-4 shrink-0 text-orange-600" aria-hidden="true" />;
  }
  if (["docx", "doc", "txt", "md", "markdown"].includes(extension)) {
    return <FileText className="h-4 w-4 shrink-0 text-sky-600" aria-hidden="true" />;
  }
  return <FileDown className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />;
}

function copyButtonClass(extra?: string) {
  return clsx(
    "inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2 text-[11px] text-muted transition hover:bg-black/[0.05] hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:hover:bg-white/[0.07]",
    extra,
  );
}

function resizeTextarea(element: HTMLTextAreaElement | null) {
  if (!element) return;
  element.style.height = "auto";
  element.style.height = `${Math.min(element.scrollHeight, 260)}px`;
}

const TOOL_STATUS_LABEL: Record<ToolCallRecord["status"], string> = {
  awaiting_permission: "等待授权",
  running: "执行中",
  done: "已完成",
  failed: "失败",
  denied: "已拒绝",
  cancelled: "已取消",
};

function ToolCallCard({ call }: { call: ToolCallRecord }) {
  let detail = "";
  let title = call.name;
  try {
    const view = describeToolCall(call.name, parseToolArguments(call.arguments));
    title = view.title;
    detail = view.detail;
  } catch {
    /* Keep raw tool name when arguments are invalid JSON. */
  }
  const pending =
    call.status === "running" || call.status === "awaiting_permission";
  const resultText = call.error || call.result || "";
  return (
    <details
      className={clsx(
        "group rounded-2xl border bg-canvas/60 text-xs",
        call.status === "failed" || call.status === "denied"
          ? "border-danger/30"
          : "border-line",
      )}
      open={pending || undefined}
    >
      <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2.5 [&::-webkit-details-marker]:hidden">
        {call.status === "running" ? (
          <LoaderCircle className="h-3.5 w-3.5 shrink-0 animate-spin text-accent" aria-hidden="true" />
        ) : (
          <Wrench
            className={clsx(
              "h-3.5 w-3.5 shrink-0",
              call.status === "done" ? "text-emerald-600" : "text-muted",
            )}
            aria-hidden="true"
          />
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium text-ink">
            {title}
            {detail ? <span className="font-normal text-faint"> · {detail}</span> : null}
          </span>
        </span>
        <span
          className={clsx(
            "shrink-0 text-[10px]",
            call.status === "done"
              ? "text-emerald-600"
              : call.status === "failed" || call.status === "denied"
                ? "text-danger"
                : "text-faint",
          )}
        >
          {TOOL_STATUS_LABEL[call.status]}
        </span>
        <ChevronDown
          className="h-3.5 w-3.5 shrink-0 text-faint transition-transform group-open:rotate-180"
          aria-hidden="true"
        />
      </summary>
      {resultText ? (
        <div className="max-h-56 overflow-auto whitespace-pre-wrap break-words border-t border-line/60 px-3 py-2.5 leading-5 text-muted">
          {resultText.length > 4000 ? `${resultText.slice(0, 4000)}…` : resultText}
        </div>
      ) : null}
    </details>
  );
}

function GeneratedFileCard({ file, index }: { file: ChatFile; index: number }) {
  const isImage =
    file.source === "image" ||
    file.mime.startsWith("image/") ||
    /\.(png|jpe?g|webp|gif)$/i.test(file.name);
  const isVideo =
    file.source === "video" ||
    file.mime.startsWith("video/") ||
    /\.(mp4|webm)$/i.test(file.name);
  const [preview, setPreview] = useState(false);
  const [filePreview, setFilePreview] = useState<FileLibraryItem | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useBackHandler(() => {
    if (!preview) return false;
    setPreview(false);
    return true;
  }, preview);

  async function handleDownload() {
    setError("");
    if (!Capacitor.isNativePlatform()) {
      const anchor = document.createElement("a");
      anchor.href = file.url;
      anchor.download = file.name;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      return;
    }
    setDownloading(true);
    try {
      const result = await LumeFiles.saveToDownloads({
        id: file.nativeId ?? file.id,
        displayName: file.name,
      });
      setNotice(result.location || "已保存到下载");
    } catch (downloadError) {
      setError(
        downloadError instanceof Error
          ? downloadError.message
          : "保存文件失败，请稍后重试。",
      );
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div
      key={`${file.id}-${index}`}
      className="overflow-hidden rounded-2xl border border-line bg-surface text-ink shadow-sm"
    >
      {isImage ? (
        <button
          type="button"
          onClick={() => setPreview(true)}
          aria-label={`查看图片 ${file.name}`}
          className="block w-full bg-canvas"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={file.url}
            alt={file.name}
            className="h-auto max-h-72 w-full object-contain"
            loading="lazy"
          />
        </button>
      ) : null}
      {isVideo ? (
        <video
          controls
          playsInline
          preload="metadata"
          src={file.url}
          className="max-h-72 w-full bg-black object-contain"
        >
          无法播放这个视频。
        </video>
      ) : null}
      <div className="flex items-center gap-2 px-3 py-2 text-[11px]">
        {isImage ? (
          <ImageIcon className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
        ) : isVideo ? (
          <VideoIcon className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
        ) : (
          fileIcon(file)
        )}
        <span className="min-w-0 flex-1 truncate" title={file.name}>
          {file.name}
        </span>
        <span className="shrink-0 text-faint">{formatBytes(file.bytes)}</span>
        {!isImage && !isVideo ? (
          <button
            type="button"
            onClick={() =>
              setFilePreview(
                fileLibraryItemFromChatFile(file, { source: "chat" }),
              )
            }
            aria-label={`预览文件 ${file.name}`}
            className="grid h-6 w-6 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-accent-soft hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => void handleDownload()}
          disabled={downloading}
          aria-label={`下载文件 ${file.name}`}
          className="grid h-6 w-6 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-accent-soft hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50"
        >
          {downloading ? (
            <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
          )}
        </button>
      </div>
      {notice ? (
        <p className="px-3 pb-2 text-[11px] leading-5 text-emerald-600 dark:text-emerald-400">
          {notice}
        </p>
      ) : null}
      {error ? (
        <p className="px-3 pb-2 text-[11px] leading-5 text-danger" role="alert">
          {error}
        </p>
      ) : null}
      {preview ? (
        <ImagePreviewOverlay
          src={file.url}
          name={file.name}
          onClose={() => setPreview(false)}
        />
      ) : null}
      <FilePreviewModal
        open={filePreview !== null}
        file={filePreview}
        onClose={() => setFilePreview(null)}
      />
    </div>
  );
}

function UserAttachment({ file }: { file: ChatFile }) {
  const isImage = file.mime.startsWith("image/");
  const isAudio = file.mime.startsWith("audio/");
  const isVideo = file.mime.startsWith("video/");
  const [preview, setPreview] = useState(false);
  const [filePreview, setFilePreview] = useState<FileLibraryItem | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState("");

  useBackHandler(() => {
    if (!preview) return false;
    setPreview(false);
    return true;
  }, preview);

  async function handleDownload() {
    setDownloadError("");
    if (!Capacitor.isNativePlatform()) {
      const anchor = document.createElement("a");
      anchor.href = file.url;
      anchor.download = file.name;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      return;
    }
    setDownloading(true);
    try {
      await LumeFiles.saveToDownloads({ id: file.id, displayName: file.name });
    } catch (error) {
      setDownloadError(
        error instanceof Error ? error.message : "保存附件失败，请稍后重试。",
      );
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-surface text-ink shadow-sm">
      {isImage ? (
        <button
          type="button"
          onClick={() => setPreview(true)}
          aria-label={`查看图片 ${file.name}`}
          className="block w-full bg-canvas"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={file.url}
            alt={file.name}
            className="h-auto max-h-64 w-full object-contain"
            loading="lazy"
          />
        </button>
      ) : null}
      {isAudio ? (
        <div className="bg-canvas p-2">
          <audio controls preload="metadata" src={file.url} className="w-full">
            无法播放这个音频。
          </audio>
        </div>
      ) : null}
      {isVideo ? (
        <video
          controls
          playsInline
          preload="metadata"
          src={file.url}
          className="max-h-64 w-full bg-black object-contain"
        >
          无法播放这个视频。
        </video>
      ) : null}
      <div className="flex items-center gap-2 px-3 py-2 text-[11px]">
        {fileIcon(file)}
        <span className="min-w-0 flex-1 truncate" title={file.name}>
          {file.name}
        </span>
        <span className="shrink-0 text-faint">{formatBytes(file.bytes)}</span>
        {!isImage && !isAudio && !isVideo ? (
          <button
            type="button"
            onClick={() =>
              setFilePreview(
                fileLibraryItemFromChatFile(file, { source: "attachment" }),
              )
            }
            aria-label={`预览文件 ${file.name}`}
            className="grid h-6 w-6 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-accent-soft hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => void handleDownload()}
          disabled={downloading}
          aria-label={`下载附件 ${file.name}`}
          className="grid h-6 w-6 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-accent-soft hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50"
        >
          {downloading ? (
            <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
          )}
        </button>
      </div>
      {downloadError ? (
        <p className="px-3 pb-2 text-[11px] leading-5 text-danger" role="alert">
          {downloadError}
        </p>
      ) : null}
      {preview ? (
        <ImagePreviewOverlay
          src={file.url}
          name={file.name}
          onClose={() => setPreview(false)}
        />
      ) : null}
      <FilePreviewModal
        open={filePreview !== null}
        file={filePreview}
        onClose={() => setFilePreview(null)}
      />
    </div>
  );
}

export const MessageItem = memo(function MessageItem({
  message,
  conversationTitle,
  canEdit,
  canRegenerate,
  busy,
  onRegenerate,
  onEditSubmit,
  onContinue,
  onBranch,
  onSummarizeSkill,
  summarizingSkill,
}: MessageItemProps) {
  const [copied, setCopied] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(message.content);
  const [exportFormat, setExportFormat] = useState<ExportFormat | null>(null);
  const [exportError, setExportError] = useState("");
  const [exportNotice, setExportNotice] = useState("");
  const [showRaw, setShowRaw] = useState(false);
  const [reasoningOpen, setReasoningOpen] = useState(
    () => message.status === "streaming",
  );
  const [nowTick, setNowTick] = useState(() => Date.now());
  const copyTimer = useRef<number | null>(null);
  const editRef = useRef<HTMLTextAreaElement>(null);
  const exportDetailsRef = useRef<HTMLDetailsElement>(null);
  const reasoningAutoCollapsedRef = useRef(false);

  useEffect(() => {
    return () => {
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
    };
  }, []);

  const streamingAssistant =
    message.role === "assistant" && message.status === "streaming";

  useEffect(() => {
    if (!streamingAssistant) return;
    setNowTick(Date.now());
    const timer = window.setInterval(() => setNowTick(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [streamingAssistant]);

  useEffect(() => {
    if (!editing) return;
    setDraft(message.content);
    const element = editRef.current;
    if (element) {
      element.focus();
      element.setSelectionRange(element.value.length, element.value.length);
      resizeTextarea(element);
    }
  }, [editing, message.content]);

  useEffect(() => {
    if (busy && editing) setEditing(false);
  }, [busy, editing]);

  // Keep the thinking panel open while only reasoning is arriving, then fold
  // it once the answer itself starts. A manual expand while the answer is
  // streaming is respected until the user folds it again.
  useEffect(() => {
    if (
      message.role !== "assistant" ||
      message.status !== "streaming" ||
      reasoningAutoCollapsedRef.current
    ) {
      return;
    }
    if (message.reasoning?.trim() && message.content.trim()) {
      reasoningAutoCollapsedRef.current = true;
      setReasoningOpen(false);
    }
  }, [message.role, message.status, message.reasoning, message.content]);

  async function handleCopy() {
    const ok = await copyText(message.content);
    if (!ok) return;
    setCopied(true);
    if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopied(false), 1600);
  }

  function startEditing() {
    setDraft(message.content);
    setEditing(true);
  }

  function cancelEditing() {
    setEditing(false);
    setDraft(message.content);
  }

  function submitEditing() {
    const value = draft.trim();
    if (!value) return;
    setEditing(false);
    onEditSubmit(message.id, value);
  }

  function handleEditKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Escape") {
      event.preventDefault();
      cancelEditing();
      return;
    }
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      submitEditing();
    }
  }

  function handleExport(format: ExportFormat) {
    setExportError("");
    setExportNotice("");
    setExportFormat(format);
    exportDetailsRef.current?.removeAttribute("open");
  }

  if (message.role === "user") {
    return (
      <article
        className="group flex justify-end py-3.5 animate-fade-up"
        aria-label="你的消息"
      >
        {editing ? (
          <div className="w-full max-w-[92%] sm:max-w-[82%]">
            <label htmlFor={`edit-${message.id}`} className="sr-only">
              编辑你的消息
            </label>
            <textarea
              id={`edit-${message.id}`}
              ref={editRef}
              value={draft}
              rows={2}
              onChange={(event) => {
                setDraft(event.target.value);
                resizeTextarea(event.currentTarget);
              }}
              onKeyDown={handleEditKeyDown}
              className="min-h-[88px] w-full resize-none rounded-2xl border border-accent/50 bg-surface p-3.5 text-[15px] leading-7 text-ink shadow-sm outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/25"
              aria-label="编辑消息内容"
            />
            {message.attachments && message.attachments.length > 0 ? (
              <p className="mt-1.5 text-right text-[11px] text-muted">
                会保留 {message.attachments.length} 个附件
              </p>
            ) : null}
            <div className="mt-2 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={cancelEditing}
                className="rounded-xl px-3 py-1.5 text-xs font-medium text-muted transition hover:bg-black/5 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:hover:bg-white/5"
              >
                取消
              </button>
              <button
                type="button"
                onClick={submitEditing}
                disabled={!draft.trim()}
                className="rounded-xl bg-accent px-3.5 py-1.5 text-xs font-medium text-white transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-canvas disabled:cursor-not-allowed disabled:opacity-50"
              >
                保存并重新发送
              </button>
            </div>
          </div>
        ) : (
          <div className="flex max-w-[92%] flex-col items-end gap-1.5 sm:max-w-[82%]">
            <div className="max-w-full rounded-3xl rounded-br-lg bg-bubble px-4 py-3 text-[15px] leading-7 text-ink shadow-sm">
              {message.content ? (
                <p className="whitespace-pre-wrap break-words">{message.content}</p>
              ) : null}
              {message.attachments && message.attachments.length > 0 ? (
                <div className={message.content ? "mt-2 space-y-2" : "space-y-2"}>
                  {message.attachments.map((file) => (
                    <UserAttachment key={file.id} file={file} />
                  ))}
                </div>
              ) : null}
            </div>
            <div className="flex items-center gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
              {message.interjected ? (
                <span className="px-1 text-[10px] text-faint">插话</span>
              ) : null}
              <button
                type="button"
                onClick={handleCopy}
                aria-label={copied ? "消息已复制" : "复制你的消息"}
                title={copied ? "已复制" : "复制"}
                className={copyButtonClass()}
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{copied ? "已复制" : "复制"}</span>
              </button>
              {canEdit && (
                <button
                  type="button"
                  onClick={startEditing}
                  aria-label="编辑你的消息"
                  title="编辑并重新发送"
                  className={copyButtonClass()}
                >
                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>编辑</span>
                </button>
              )}
              {onBranch && !busy && (
                <button
                  type="button"
                  onClick={() => onBranch(message.id)}
                  aria-label="从此消息创建分支"
                  title="从此消息创建分支"
                  className={copyButtonClass()}
                >
                  <GitBranch className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>分支</span>
                </button>
              )}
            </div>
          </div>
        )}
      </article>
    );
  }

  const isStreaming = message.status === "streaming";
  const isError = message.status === "error";
  const isStopped = message.status === "stopped";
  const reasoningText = message.reasoning?.trim() ?? "";
  const reasoningPending = isStreaming && !message.content.trim();
  const waitedSeconds = Math.max(
    0,
    Math.floor((nowTick - message.createdAt) / 1000),
  );

  return (
    <article
      className="group flex gap-3 py-5 animate-fade-up sm:gap-4"
      aria-label="Lume 的回复"
    >
      <div className="mt-0.5 hidden shrink-0 sm:block">
        <LogoMark size="sm" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="mb-2 flex items-center gap-2 text-xs font-medium text-muted">
          <LogoMark size="xs" className="sm:hidden" />
          <span>Lume</span>
          {isStreaming && (
            <span className="inline-flex items-center gap-1.5 text-faint">
              <span
                className="inline-flex items-center gap-0.5"
                aria-hidden="true"
              >
                <span className="h-1 w-1 animate-dot-bounce rounded-full bg-muted [animation-delay:-0.2s]" />
                <span className="h-1 w-1 animate-dot-bounce rounded-full bg-muted [animation-delay:-0.1s]" />
                <span className="h-1 w-1 animate-dot-bounce rounded-full bg-muted" />
              </span>
              正在生成
              {waitedSeconds > 0 ? (
                <span className="text-faint">已等待 {waitedSeconds}s</span>
              ) : null}
            </span>
          )}
          {isStopped && <span className="text-faint">已停止生成</span>}
          {isError && <span className="text-danger">生成失败</span>}
          {message.interrupted ? (
            <span className="text-faint">被插话打断</span>
          ) : null}
          {!isStreaming && message.timing ? (
            <span className="text-faint">
              {message.timing.firstByteMs !== null
                ? `首字节 ${(message.timing.firstByteMs / 1000).toFixed(1)}s`
                : ""}
              {message.timing.totalMs !== null && message.timing.totalMs > 0
                ? `${message.timing.firstByteMs !== null ? " · " : ""}总用时 ${(message.timing.totalMs / 1000).toFixed(1)}s`
                : ""}
            </span>
          ) : null}
        </div>

        {reasoningText ? (
          <details
            className="mb-3 rounded-2xl border border-line bg-canvas/60"
            open={reasoningOpen}
            onToggle={(event) => setReasoningOpen(event.currentTarget.open)}
          >
            <summary className="flex cursor-pointer list-none items-center gap-2 px-3.5 py-2.5 text-xs font-medium text-muted [&::-webkit-details-marker]:hidden">
              <ChevronDown
                className={clsx(
                  "h-3.5 w-3.5 transition-transform",
                  reasoningOpen ? "rotate-0" : "-rotate-90",
                )}
                aria-hidden="true"
              />
              <span>思考过程</span>
              <span className="text-faint">
                {reasoningPending ? "思考中…" : `${reasoningText.length} 字`}
              </span>
            </summary>
            <div className="max-h-72 overflow-y-auto whitespace-pre-wrap break-words border-t border-line/60 px-3.5 py-3 text-xs leading-6 text-muted">
              {reasoningText}
            </div>
          </details>
        ) : null}

        {message.toolCalls && message.toolCalls.length > 0 ? (
          <div className="mb-3 space-y-2">
            {message.toolCalls.map((call) => (
              <ToolCallCard key={call.id} call={call} />
            ))}
          </div>
        ) : null}

        {showRaw && !isStreaming ? (
          <pre className="whitespace-pre-wrap break-words font-sans text-[15px] leading-7 text-ink">
            {message.content}
          </pre>
        ) : (
          <Markdown content={message.content} />
        )}

        {message.files && message.files.length > 0 ? (
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {message.files.map((file, index) => (
              <GeneratedFileCard key={`${file.id}-${index}`} file={file} index={index} />
            ))}
          </div>
        ) : null}

        {exportError ? (
          <p role="alert" className="mt-2 text-[11px] text-danger">
            导出失败：{exportError}
          </p>
        ) : null}
        {exportNotice ? (
          <p role="status" className="mt-2 text-[11px] text-emerald-600 dark:text-emerald-400">
            {exportNotice}
          </p>
        ) : null}

        {isStreaming && (
          <div className="mt-1 flex items-center gap-1.5 text-faint" aria-hidden="true">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent" />
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent [animation-delay:150ms]" />
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent [animation-delay:300ms]" />
          </div>
        )}

        {isError && (
          <div
            role="alert"
            className="mt-2 flex items-start gap-2.5 rounded-xl border border-danger/30 bg-danger/[0.06] px-3.5 py-2.5 text-sm leading-6 text-danger"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{message.error || "生成失败，请重试。"}</span>
          </div>
        )}

        {!isStreaming && (
          <div className="mt-2 flex flex-wrap items-center gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
            {message.content.trim() && (
              <button
                type="button"
                onClick={handleCopy}
                aria-label={copied ? "回复已复制" : "复制回复"}
                title={copied ? "已复制" : "复制"}
                className={copyButtonClass()}
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{copied ? "已复制" : "复制"}</span>
              </button>
            )}
            {message.content.trim() ? (
              <button
                type="button"
                onClick={() => setShowRaw((value) => !value)}
                aria-label={showRaw ? "渲染 Markdown" : "查看原文"}
                title={showRaw ? "渲染显示" : "查看 Markdown 原文"}
                className={copyButtonClass()}
              >
                <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{showRaw ? "渲染显示" : "查看原文"}</span>
              </button>
            ) : null}
            {!isStreaming && message.content.trim() ? (
              <details ref={exportDetailsRef} className="relative">
                <summary
                  className={copyButtonClass("list-none cursor-pointer [&::-webkit-details-marker]:hidden")}
                  title="把这条回复导出为文件"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>导出</span>
                </summary>
                <div className="absolute bottom-full left-0 z-20 mb-2 w-40 overflow-hidden rounded-xl border border-line bg-surface p-1 shadow-lift">
                  {EXPORT_FORMATS.map((item) => (
                    <button
                      key={item.format}
                      type="button"
                      onClick={() => handleExport(item.format)}
                      className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-ink transition hover:bg-accent-soft focus-visible:bg-accent-soft focus-visible:outline-none disabled:cursor-wait disabled:opacity-60"
                    >
                      <span>{item.label}</span>
                      <span className="inline-flex items-center gap-1 text-[10px] text-faint">
                        {item.ext}
                      </span>
                    </button>
                  ))}
                </div>
              </details>
            ) : null}
            {canRegenerate && (
              <button
                type="button"
                onClick={() => onRegenerate(message.id)}
                aria-label={isError ? "重试生成" : "重新生成回复"}
                title={isError ? "重试" : "重新生成"}
                className={copyButtonClass()}
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{isError ? "重试" : "重新生成"}</span>
              </button>
            )}
            {onContinue && !busy && (
              <button
                type="button"
                onClick={() => onContinue(message.id)}
                aria-label="继续生成"
                title="继续生成"
                className={copyButtonClass()}
              >
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                <span>继续</span>
              </button>
            )}
            {onBranch && !busy && (
              <button
                type="button"
                onClick={() => onBranch(message.id)}
                aria-label="从此消息创建分支"
                title="从此消息创建分支"
                className={copyButtonClass()}
              >
                <GitBranch className="h-3.5 w-3.5" aria-hidden="true" />
                <span>分支</span>
              </button>
            )}
            {onSummarizeSkill &&
            !busy &&
            message.role === "assistant" &&
            message.content.trim() &&
            message.status !== "streaming" ? (
              <button
                type="button"
                onClick={() => onSummarizeSkill(message.id)}
                disabled={summarizingSkill}
                aria-label="把这条回复总结为技能"
                title="把这条回复的方法总结成可复用技能"
                className={copyButtonClass("disabled:cursor-wait disabled:opacity-60")}
              >
                {summarizingSkill ? (
                  <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{summarizingSkill ? "总结中" : "总结为技能"}</span>
              </button>
            ) : null}
          </div>
        )}
        <ExportPreviewModal
          open={exportFormat !== null}
          format={exportFormat ?? "txt"}
          title={conversationTitle || "Lume 导出"}
          content={message.content}
          onClose={() => setExportFormat(null)}
          onExported={(notice) => setExportNotice(notice)}
        />
      </div>
    </article>
  );
});
