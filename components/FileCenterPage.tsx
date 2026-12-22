"use client";

import { useMemo, useState } from "react";
import {
  Download,
  Eraser,
  Eye,
  FileAudio,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo,
  FolderOpen,
  HardDrive,
  LoaderCircle,
  Presentation,
  RefreshCw,
  Search,
  Share2,
  Trash2,
} from "lucide-react";
import { clsx } from "clsx";
import { Capacitor } from "@capacitor/core";

import { FullScreenPage } from "@/components/FullScreenPage";
import { FilePreviewModal } from "@/components/FilePreviewModal";
import { useConfirmation } from "@/components/ConfirmDialog";
import { Select } from "@/components/Select";
import {
  LumeFiles,
  shareNativeFile,
} from "@/lib/client/files";
import {
  fileExtension,
  fileLibraryStats,
  filterFileLibrary,
  type FileLibraryItem,
  type FileLibraryKind,
  type FileLibrarySort,
  type FileLibrarySource,
} from "@/lib/client/file-library";

interface FileCenterPageProps {
  items: FileLibraryItem[];
  onClose: () => void;
  zIndex?: number;
  onDeleteFile: (item: FileLibraryItem) => Promise<void> | void;
  onCleanupCache: () => Promise<{ deleted: number; freedBytes: number }>;
}

const KIND_TABS: Array<{ value: FileLibraryKind | "all"; label: string }> = [
  { value: "all", label: "全部" },
  { value: "image", label: "图片" },
  { value: "video", label: "视频" },
  { value: "document", label: "文档" },
  { value: "audio", label: "音频" },
  { value: "other", label: "其他" },
];

const SOURCE_TABS: Array<{ value: FileLibrarySource | "all"; label: string }> = [
  { value: "all", label: "全部来源" },
  { value: "chat", label: "对话生成" },
  { value: "media", label: "媒体库" },
  { value: "attachment", label: "附件" },
];

const SORT_OPTIONS: Array<{ value: FileLibrarySort; label: string }> = [
  { value: "newest", label: "最新优先" },
  { value: "oldest", label: "最早优先" },
  { value: "largest", label: "体积最大" },
  { value: "name", label: "按名称" },
];

function formatBytes(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "0 B";
  if (value < 1024) return `${Math.round(value)} B`;
  if (value < 1024 * 1024) return `${Math.round((value / 1024) * 10) / 10} KB`;
  if (value < 1024 * 1024 * 1024) {
    return `${Math.round((value / (1024 * 1024)) * 10) / 10} MB`;
  }
  return `${Math.round((value / (1024 * 1024 * 1024)) * 100) / 100} GB`;
}

function formatTime(timestamp: number): string {
  if (!timestamp) return "";
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getMonth() + 1}/${date.getDate()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function sourceLabel(source: FileLibrarySource): string {
  if (source === "media") return "媒体库";
  if (source === "attachment") return "附件";
  return "对话";
}

function kindIcon(kind: FileLibraryKind, name: string) {
  if (kind === "image") return <FileImage className="h-4 w-4 text-accent" aria-hidden="true" />;
  if (kind === "video") return <FileVideo className="h-4 w-4 text-accent" aria-hidden="true" />;
  if (kind === "audio") return <FileAudio className="h-4 w-4 text-accent" aria-hidden="true" />;
  if (kind === "document") {
    const extension = fileExtension(name);
    if (["xlsx", "xls", "csv"].includes(extension)) {
      return <FileSpreadsheet className="h-4 w-4 text-emerald-600" aria-hidden="true" />;
    }
    if (["pptx", "ppt"].includes(extension)) {
      return <Presentation className="h-4 w-4 text-orange-600" aria-hidden="true" />;
    }
    return <FileText className="h-4 w-4 text-sky-600" aria-hidden="true" />;
  }
  return <FolderOpen className="h-4 w-4 text-muted" aria-hidden="true" />;
}

async function downloadItem(item: FileLibraryItem): Promise<string> {
  if (Capacitor.isNativePlatform() && item.nativeId) {
    const result = await LumeFiles.saveToDownloads({
      id: item.nativeId,
      displayName: item.name,
    });
    return result.location || "已保存到下载目录";
  }
  if (item.url) {
    const anchor = document.createElement("a");
    anchor.href = item.url;
    anchor.download = item.name;
    anchor.target = "_blank";
    anchor.rel = "noopener";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    return `已开始下载 ${item.name}`;
  }
  throw new Error("没有可下载的文件地址。");
}

async function shareItem(item: FileLibraryItem): Promise<void> {
  if (Capacitor.isNativePlatform() && item.nativeId) {
    await shareNativeFile(item.nativeId);
    return;
  }
  if (typeof navigator.share === "function" && item.url) {
    const response = await fetch(item.url);
    const blob = await response.blob();
    const file = new File([blob], item.name, { type: blob.type || item.mime });
    await navigator.share({ files: [file], title: item.name });
    return;
  }
  throw new Error("当前环境不支持系统分享，请先下载文件。");
}

export function FileCenterPage({
  items,
  onClose,
  zIndex,
  onDeleteFile,
  onCleanupCache,
}: FileCenterPageProps) {
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<FileLibraryKind | "all">("all");
  const [source, setSource] = useState<FileLibrarySource | "all">("all");
  const [sort, setSort] = useState<FileLibrarySort>("newest");
  const [previewItem, setPreviewItem] = useState<FileLibraryItem | null>(null);
  const [busyId, setBusyId] = useState("");
  const [cleaning, setCleaning] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const stats = useMemo(() => fileLibraryStats(items), [items]);
  const filtered = useMemo(
    () => filterFileLibrary(items, { query, kind, source, sort }),
    [items, query, kind, source, sort],
  );

  async function handleDownload(item: FileLibraryItem) {
    setError("");
    setBusyId(item.id);
    try {
      const message = await downloadItem(item);
      setNotice(message);
    } catch (downloadError) {
      setError(
        downloadError instanceof Error ? downloadError.message : "下载文件失败。",
      );
    } finally {
      setBusyId("");
    }
  }

  async function handleShare(item: FileLibraryItem) {
    setError("");
    try {
      await shareItem(item);
    } catch (shareError) {
      setError(
        shareError instanceof Error ? shareError.message : "分享文件失败。",
      );
    }
  }

  function requestDelete(item: FileLibraryItem) {
    ask({
      title: "删除文件",
      description: `确定删除「${item.name}」吗？该文件会从本机文件和会话引用中移除。`,
      onConfirm: () => { void handleDelete(item); },
    });
  }

  async function handleDelete(item: FileLibraryItem) {
    setError("");
    try {
      await onDeleteFile(item);
      setPreviewItem((current) => (current?.id === item.id ? null : current));
      setNotice(`已删除 ${item.name}`);
    } catch (deleteError) {
      setError(
        deleteError instanceof Error ? deleteError.message : "删除文件失败。",
      );
    }
  }

  const { ask, dialog } = useConfirmation();

  function requestCleanup() {
    ask({
      title: "清理缓存",
      description: "清理本机媒体目录中未被对话或媒体库引用的文件？正在使用的文件会保留。",
      onConfirm: () => { void handleCleanup(); },
    });
  }

  async function handleCleanup() {
    setError("");
    setCleaning(true);
    try {
      const result = await onCleanupCache();
      setNotice(
        result.deleted > 0
          ? `已清理 ${result.deleted} 个缓存文件，释放 ${formatBytes(result.freedBytes)}`
          : "没有可清理的孤立缓存文件。",
      );
    } catch (cleanupError) {
      setError(
        cleanupError instanceof Error ? cleanupError.message : "清理缓存失败。",
      );
    } finally {
      setCleaning(false);
    }
  }

  return (
    <FullScreenPage
      title="文件中心"
      onClose={onClose}
      zIndex={zIndex}
      right={
        <button
          type="button"
          onClick={() => {
            setNotice("文件索引已同步");
            setError("");
          }}
          aria-label="刷新文件索引"
          className="grid h-9 w-9 place-items-center rounded-xl text-muted transition hover:bg-black/5 hover:text-ink dark:hover:bg-white/[0.07]"
        >
          <RefreshCw className="h-[17px] w-[17px]" aria-hidden="true" />
        </button>
      }
    >
      <div className="mx-auto w-full max-w-5xl space-y-4 px-3 py-4 sm:px-6">
        <section className="rounded-3xl border border-line bg-surface p-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-ink">
            <HardDrive className="h-4 w-4 text-accent" aria-hidden="true" />
            本机文件概览
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className="rounded-2xl bg-canvas px-3 py-2.5">
              <p className="text-[10px] text-faint">文件总数</p>
              <p className="mt-0.5 text-lg font-semibold text-ink">{stats.count}</p>
            </div>
            <div className="rounded-2xl bg-canvas px-3 py-2.5">
              <p className="text-[10px] text-faint">占用空间</p>
              <p className="mt-0.5 text-lg font-semibold text-ink">
                {formatBytes(stats.bytes)}
              </p>
            </div>
            {(["image", "video", "document", "attachment"] as const).map((key) => {
              if (key === "attachment") {
                const count = items.filter((item) => item.source === "attachment").length;
                return (
                  <div key={key} className="rounded-2xl bg-canvas px-3 py-2.5">
                    <p className="text-[10px] text-faint">用户附件</p>
                    <p className="mt-0.5 text-lg font-semibold text-ink">{count}</p>
                  </div>
                );
              }
              const entry = stats.byKind[key];
              const label = key === "image" ? "图片" : key === "video" ? "视频" : "文档";
              return (
                <div key={key} className="rounded-2xl bg-canvas px-3 py-2.5">
                  <p className="text-[10px] text-faint">{label}</p>
                  <p className="mt-0.5 text-lg font-semibold text-ink">{entry.count}</p>
                </div>
              );
            })}
          </div>
        </section>

        <section className="space-y-3 rounded-3xl border border-line bg-surface p-4">
          <div className="flex flex-col gap-2 sm:flex-row">
            <label className="relative min-w-0 flex-1">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-faint"
                aria-hidden="true"
              />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="搜索文件名、对话、提示词或模型…"
                aria-label="搜索文件"
                className="h-10 w-full rounded-xl border border-line bg-canvas pl-9 pr-3 text-sm text-ink outline-none placeholder:text-faint focus:border-accent/50 focus:ring-2 focus:ring-accent/20"
              />
            </label>
            <div className="flex items-center gap-2">
              <Select
                value={sort}
                onChange={(value) => setSort(value as FileLibrarySort)}
                options={SORT_OPTIONS}
                ariaLabel="文件排序"
                title="文件排序"
                className="h-10 w-[7.5rem] text-xs"
              />
              <button
                type="button"
                onClick={requestCleanup}
                disabled={cleaning}
                className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-line px-3 text-xs font-medium text-muted transition hover:border-accent/40 hover:text-accent disabled:opacity-60"
              >
                {cleaning ? (
                  <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Eraser className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                清理缓存
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {KIND_TABS.map((tab) => (
              <button
                key={tab.value}
                type="button"
                onClick={() => setKind(tab.value)}
                className={clsx(
                  "rounded-full border px-2.5 py-1 text-[11px] transition",
                  kind === tab.value
                    ? "border-accent bg-accent text-white"
                    : "border-line bg-canvas text-muted hover:text-ink",
                )}
              >
                {tab.label}
              </button>
            ))}
            <span className="mx-1 h-4 w-px bg-line" aria-hidden="true" />
            {SOURCE_TABS.map((tab) => (
              <button
                key={tab.value}
                type="button"
                onClick={() => setSource(tab.value)}
                className={clsx(
                  "rounded-full px-2.5 py-1 text-[11px] transition",
                  source === tab.value
                    ? "bg-accent-soft font-medium text-accent"
                    : "text-muted hover:text-ink",
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {notice ? (
            <p className="rounded-xl bg-emerald-500/10 px-3 py-2 text-[11px] leading-5 text-emerald-700 dark:text-emerald-400">
              {notice}
            </p>
          ) : null}
          {error ? (
            <p className="rounded-xl bg-danger/10 px-3 py-2 text-[11px] leading-5 text-danger" role="alert">
              {error}
            </p>
          ) : null}
        </section>

        {filtered.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-line bg-surface px-4 py-14 text-center">
            <FolderOpen className="mx-auto h-8 w-8 text-faint" aria-hidden="true" />
            <p className="mt-3 text-sm font-medium text-ink">没有找到文件</p>
            <p className="mt-1 text-xs leading-5 text-muted">
              对话中生成的图片、视频、文档，以及媒体库和附件会汇总到这里。
            </p>
          </div>
        ) : (
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {filtered.map((item) => (
              <article
                key={item.id}
                className="flex min-w-0 gap-3 rounded-2xl border border-line bg-surface p-3"
              >
                <button
                  type="button"
                  onClick={() => setPreviewItem(item)}
                  aria-label={`预览文件 ${item.name}`}
                  className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-xl border border-line bg-canvas"
                >
                  {item.kind === "image" && item.url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={item.url}
                      alt={item.name}
                      className="h-full w-full object-cover"
                      loading="lazy"
                    />
                  ) : (
                    kindIcon(item.kind, item.name)
                  )}
                </button>
                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => setPreviewItem(item)}
                    className="block w-full text-left"
                  >
                    <p className="truncate text-xs font-medium text-ink" title={item.name}>
                      {item.name}
                    </p>
                  </button>
                  <p className="mt-0.5 truncate text-[10px] text-faint">
                    {formatBytes(item.bytes)}
                    {item.createdAt ? ` · ${formatTime(item.createdAt)}` : ""}
                    {` · ${sourceLabel(item.source)}`}
                  </p>
                  {item.conversationTitle ? (
                    <p className="mt-0.5 truncate text-[10px] text-muted">
                      来自「{item.conversationTitle}」
                    </p>
                  ) : item.prompt ? (
                    <p className="mt-0.5 truncate text-[10px] text-muted">{item.prompt}</p>
                  ) : null}
                  <div className="mt-1.5 flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setPreviewItem(item)}
                      aria-label={`预览 ${item.name}`}
                      title="预览"
                      className="grid h-7 w-7 place-items-center rounded-lg text-muted transition hover:bg-accent-soft hover:text-accent"
                    >
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDownload(item)}
                      disabled={busyId === item.id}
                      aria-label={`下载 ${item.name}`}
                      title="下载"
                      className="grid h-7 w-7 place-items-center rounded-lg text-muted transition hover:bg-accent-soft hover:text-accent disabled:opacity-50"
                    >
                      {busyId === item.id ? (
                        <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleShare(item)}
                      aria-label={`分享 ${item.name}`}
                      title="分享"
                      className="grid h-7 w-7 place-items-center rounded-lg text-muted transition hover:bg-accent-soft hover:text-accent"
                    >
                      <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => requestDelete(item)}
                      aria-label={`删除 ${item.name}`}
                      title="删除"
                      className="grid h-7 w-7 place-items-center rounded-lg text-muted transition hover:bg-danger/10 hover:text-danger"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}

        <FilePreviewModal
          open={previewItem !== null}
          file={previewItem}
          onClose={() => setPreviewItem(null)}
          onDownload={handleDownload}
          onShare={handleShare}
          onDelete={requestDelete}
        />
        {dialog}
      </div>
    </FullScreenPage>
  );
}
