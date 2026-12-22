"use client";

import { useEffect, useState } from "react";
import { AlertCircle, Download, LoaderCircle, Share2, Trash2 } from "lucide-react";
import { Capacitor } from "@capacitor/core";

import {
  LumeExtensions,
  OFFICE_PLUGIN_ID,
  RUNTIME_PLUGIN_ID,
  isPluginReady,
} from "@/lib/client/extensions";
import {
  LumeFiles,
  readAnyFileBase64,
  type RenderedPdfPage,
} from "@/lib/client/files";
import {
  fileExtension,
  type FileLibraryItem,
} from "@/lib/client/file-library";
import { Modal } from "@/components/Modal";
import { ImageViewer } from "@/components/ImageViewer";

interface FilePreviewModalProps {
  open: boolean;
  file: FileLibraryItem | null;
  onClose: () => void;
  onDownload?: (file: FileLibraryItem) => void | Promise<void>;
  onShare?: (file: FileLibraryItem) => void | Promise<void>;
  onDelete?: (file: FileLibraryItem) => void | Promise<void>;
}

const OFFICE_EXTENSIONS = new Set([
  "doc",
  "docx",
  "xls",
  "xlsx",
  "ppt",
  "pptx",
  "odt",
  "ods",
  "odp",
  "rtf",
]);
const TEXT_EXTENSIONS = new Set([
  "txt",
  "md",
  "markdown",
  "csv",
  "json",
  "log",
  "xml",
  "html",
  "htm",
  "yml",
  "yaml",
]);

function base64ToText(base64: string): string {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return new TextDecoder("utf-8").decode(bytes);
}

async function readFileBase64(
  file: FileLibraryItem,
): Promise<{ base64: string; mime: string }> {
  if (Capacitor.isNativePlatform() && file.nativeId) {
    const data = await readAnyFileBase64(file.nativeId);
    return { base64: data.base64, mime: data.mime || file.mime };
  }
  if (file.url.startsWith("data:")) {
    const comma = file.url.indexOf(",");
    return {
      base64: comma >= 0 ? file.url.slice(comma + 1) : "",
      mime: file.mime,
    };
  }
  const response = await fetch(file.url);
  if (!response.ok) throw new Error("读取文件失败，请稍后重试。");
  const blob = await response.blob();
  const base64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const value = typeof reader.result === "string" ? reader.result : "";
      const comma = value.indexOf(",");
      resolve(comma >= 0 ? value.slice(comma + 1) : "");
    };
    reader.onerror = () => reject(new Error("读取文件失败，请稍后重试。"));
    reader.readAsDataURL(blob);
  });
  return { base64, mime: blob.type || file.mime };
}

export function FilePreviewModal({
  open,
  file,
  onClose,
  onDownload,
  onShare,
  onDelete,
}: FilePreviewModalProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [pages, setPages] = useState<RenderedPdfPage[]>([]);
  const [pageInfo, setPageInfo] = useState("");
  const [textPreview, setTextPreview] = useState("");
  const [dataUrl, setDataUrl] = useState("");
  const [officeLoading, setOfficeLoading] = useState(false);
  const [fullScreen, setFullScreen] = useState(false);

  const extension = file ? fileExtension(file.name) : "";
  const isImage = file?.kind === "image";
  const isVideo = file?.kind === "video";
  const isAudio = file?.kind === "audio";
  const isPdf = extension === "pdf" || file?.mime === "application/pdf";
  const isOffice = OFFICE_EXTENSIONS.has(extension);
  const isText = TEXT_EXTENSIONS.has(extension);

  useEffect(() => {
    let cancelled = false;
    setFullScreen(false);
    setError("");
    setPages([]);
    setPageInfo("");
    setTextPreview("");
    setDataUrl("");
    setOfficeLoading(false);
    if (!open || !file) return;

    async function load() {
      if (!file) return;
      if (isImage || isVideo || isAudio) {
        if (file.url) {
          setDataUrl(file.url);
          return;
        }
        if (file.nativeId) {
          try {
            const data = await readFileBase64(file);
            if (!cancelled) {
              setDataUrl(`data:${data.mime || file.mime};base64,${data.base64}`);
            }
          } catch (loadError) {
            if (!cancelled) {
              setError(
                loadError instanceof Error
                  ? loadError.message
                  : "加载文件失败，请稍后重试。",
              );
            }
          }
        }
        return;
      }
      if (isPdf || isOffice) {
        setLoading(true);
        try {
          let pdfBase64 = "";
          if (isOffice) {
            if (!Capacitor.isNativePlatform()) {
              throw new Error("Office 文档预览需要在 Lume App 内使用。");
            }
            if (!(await isPluginReady(OFFICE_PLUGIN_ID))) {
              throw new Error("办公文件插件已停用，请在「插件」页启用后再预览。");
            }
            if (!(await isPluginReady(RUNTIME_PLUGIN_ID))) {
              throw new Error("虚拟运行环境未安装或已停用，请先在「插件」页安装并启用。");
            }
            const source = await readFileBase64(file);
            setOfficeLoading(true);
            const converted = await LumeExtensions.convertWithOffice({
              inputName: file.name,
              inputBase64: source.base64,
              target: "pdf",
            });
            setOfficeLoading(false);
            if (!converted.ok) {
              throw new Error(
                converted.output ||
                  "Office 文档转换失败，请确认已安装「办公文件（LibreOffice）」插件。",
              );
            }
            pdfBase64 = converted.base64;
          } else {
            if (!Capacitor.isNativePlatform()) {
              throw new Error("PDF 预览需要在 Lume App 内使用。");
            }
            const source = await readFileBase64(file);
            pdfBase64 = source.base64;
          }
          const rendered = await LumeFiles.renderPdfPages({
            data: pdfBase64,
            maxPages: 8,
          });
          if (cancelled) return;
          setPages(rendered.pages);
          setPageInfo(
            rendered.truncated
              ? `显示前 ${rendered.pages.length} 页，共 ${rendered.totalPages} 页`
              : `共 ${rendered.totalPages} 页`,
          );
        } catch (loadError) {
          if (!cancelled) {
            const message =
              loadError instanceof Error ? loadError.message : String(loadError);
            if (message.includes("encrypted_pdf")) {
              setError("这份 PDF 经过加密，无法预览。请下载后使用其他应用打开。");
            } else if (isOffice) {
              setError(
                message ||
                  "Office 文档预览失败，请确认已安装「办公文件（LibreOffice）」插件。",
              );
            } else {
              setError(
                message && message !== "pdf_render_failed"
                  ? `PDF 预览失败：${message}`
                  : "PDF 预览失败，请下载后查看。",
              );
            }
          }
        } finally {
          if (!cancelled) {
            setLoading(false);
            setOfficeLoading(false);
          }
        }
        return;
      }
      if (isText) {
        setLoading(true);
        try {
          const source = await readFileBase64(file);
          if (!cancelled) setTextPreview(base64ToText(source.base64));
        } catch (loadError) {
          if (!cancelled) {
            setError(
              loadError instanceof Error
                ? loadError.message
                : "读取文本文件失败，请稍后重试。",
            );
          }
        } finally {
          if (!cancelled) setLoading(false);
        }
        return;
      }
      setError("暂不支持预览此类型的文件，可以下载后使用其他应用打开。");
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [open, file, isImage, isVideo, isAudio, isPdf, isOffice, isText]);

  const showPdf = pages.length > 0;
  const showUnsupported = !loading && !showPdf && !textPreview && !isImage && !isVideo && !isAudio;

  return (
    <>
    <Modal
      open={open}
      title={file?.name ?? "文件预览"}
      onClose={onClose}
      className="!w-[min(96vw,64rem)]"
    >
      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
        {(isImage || isVideo || isAudio) && dataUrl ? (
          <div className="flex flex-col items-center gap-3">
            {isImage ? (
              <button
                type="button"
                onClick={() => setFullScreen(true)}
                aria-label="全屏预览图片"
                className="max-w-full cursor-zoom-in rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={dataUrl} alt={file?.name ?? "图片预览"} className="max-h-[65dvh] max-w-full object-contain" />
              </button>
            ) : isVideo ? (
              <video
                controls
                playsInline
                preload="metadata"
                src={dataUrl}
                className="max-h-[65dvh] w-full bg-black"
              >
                无法播放这个视频。
              </video>
            ) : (
              <audio controls src={dataUrl} className="w-full" />
            )}
            {file ? (
              <p className="text-center text-[11px] leading-5 text-faint">
                {file.mime || file.kind}
                {file.bytes ? ` · ${file.bytes} 字节` : ""}
              </p>
            ) : null}
          </div>
        ) : null}

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted">
            <LoaderCircle className="h-4 w-4 animate-spin text-accent" aria-hidden="true" />
            {officeLoading ? "正在用插件转换 Office 文档…" : "正在加载预览…"}
          </div>
        ) : null}

        {showPdf ? (
          <div className="space-y-4">
            <p className="text-center text-[11px] text-faint">{pageInfo}</p>
            {pages.map((page, index) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={index}
                src={`data:image/jpeg;base64,${page.base64}`}
                alt={`第 ${index + 1} 页`}
                className="mx-auto h-auto w-full max-w-3xl rounded-xl border border-line bg-white shadow-sm"
              />
            ))}
            {pageInfo.includes("显示前") ? (
              <p className="text-center text-[11px] leading-5 text-faint">
                仅渲染预览前几页；完整内容请下载后查看或分享。
              </p>
            ) : null}
          </div>
        ) : null}

        {textPreview ? (
          <pre className="max-h-[65dvh] overflow-auto whitespace-pre-wrap break-words rounded-2xl border border-line bg-canvas p-4 font-mono text-[12px] leading-6 text-ink">
            {textPreview}
          </pre>
        ) : null}

        {error ? (
          <div
            className="flex items-start gap-2 rounded-2xl border border-danger/30 bg-danger/5 px-4 py-3 text-sm leading-6 text-danger"
            role="alert"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        ) : null}

        {showUnsupported && !error ? (
          <p className="py-10 text-center text-sm text-muted">
            暂不支持预览此类型的文件，可以下载后使用其他应用打开。
          </p>
        ) : null}
      </div>

      {file && (onDownload || onShare || onDelete) ? (
        <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-line/70 px-4 py-3">
          {onDownload ? (
            <button
              type="button"
              onClick={() => void onDownload(file)}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-line px-3 text-xs font-medium text-ink transition hover:bg-black/[0.04] dark:hover:bg-white/[0.06]"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              下载
            </button>
          ) : null}
          {onShare ? (
            <button
              type="button"
              onClick={() => void onShare(file)}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-line px-3 text-xs font-medium text-ink transition hover:bg-black/[0.04] dark:hover:bg-white/[0.06]"
            >
              <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
              分享
            </button>
          ) : null}
          {onDelete ? (
            <button
              type="button"
              onClick={() => void onDelete(file)}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-danger/30 px-3 text-xs font-medium text-danger transition hover:bg-danger/5"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              删除
            </button>
          ) : null}
        </footer>
      ) : null}
    </Modal>
    {open && isImage && fullScreen && dataUrl ? (
      <ImageViewer key={file?.id} src={dataUrl} name={file?.name ?? "图片预览"} onClose={() => setFullScreen(false)} />
    ) : null}
    </>
  );
}
