"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertCircle, Check, Download, LoaderCircle } from "lucide-react";
import { clsx } from "clsx";

import { Modal } from "@/components/Modal";
import { Select } from "@/components/Select";
import {
  normalizeExportStyle,
  renderExport,
  saveExportFile,
  type ExportAlign,
  type ExportFormat,
  type ExportSlide,
  type ExportStyle,
  type ExportTable,
} from "@/lib/client/export";

const FORMAT_LABELS: Record<ExportFormat, string> = {
  txt: "文本",
  md: "Markdown",
  docx: "Word",
  xlsx: "Excel",
  pptx: "PowerPoint",
  pdf: "PDF",
  csv: "CSV",
};

const FONT_OPTIONS = ["", "宋体", "黑体", "楷体", "微软雅黑", "Times New Roman", "Arial"];
const BODY_SIZES = [10.5, 11, 12, 14, 16];
const TITLE_SIZES = [16, 18, 22, 24, 28];

interface ExportPreviewModalProps {
  open: boolean;
  format: ExportFormat;
  title: string;
  content: string;
  sheets?: ExportTable[];
  slides?: ExportSlide[];
  onClose: () => void;
  onExported?: (message: string) => void;
}

function alignLabel(align: ExportAlign): string {
  if (align === "center") return "居中";
  if (align === "right") return "右对齐";
  if (align === "justify") return "两端对齐";
  return "左对齐";
}

function previewLines(content: string): string[] {
  return content
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) =>
      line
        .replace(/^#{1,6}\s+/, "")
        .replace(/^\s*[-*+]\s+/, "• ")
        .replace(/\*\*([^*]+)\*\*/g, "$1")
        .replace(/`([^`]+)`/g, "$1"),
    );
}

export function ExportPreviewModal({
  open,
  format,
  title,
  content,
  sheets,
  slides,
  onClose,
  onExported,
}: ExportPreviewModalProps) {
  const [documentTitle, setDocumentTitle] = useState(title);
  const [titleAlign, setTitleAlign] = useState<ExportAlign>("left");
  const [bodyAlign, setBodyAlign] = useState<ExportAlign>("left");
  const [fontFamily, setFontFamily] = useState("");
  const [fontSizePt, setFontSizePt] = useState(11);
  const [titleFontSizePt, setTitleFontSizePt] = useState(18);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!open) return;
    setDocumentTitle(title);
    setTitleAlign("left");
    setBodyAlign("left");
    setFontFamily("");
    setFontSizePt(11);
    setTitleFontSizePt(18);
    setExporting(false);
    setError("");
    setNotice("");
  }, [open, title, format]);

  const supportsStyle = format === "docx" || format === "pptx" || format === "pdf";
  const style: ExportStyle = normalizeExportStyle({
    titleAlign,
    bodyAlign,
    fontFamily,
    fontSizePt,
    titleFontSizePt,
  });

  const lines = useMemo(() => {
    if (format === "pptx" && slides && slides.length > 0) {
      const first = slides[0];
      return [first.title ?? "", ...(first.bullets ?? []), first.content ?? ""].filter(Boolean);
    }
    return previewLines(content).slice(0, 80);
  }, [content, format, slides]);

  const previewFont = fontFamily
    ? `"${fontFamily}", "PingFang SC", "Microsoft YaHei", sans-serif`
    : undefined;

  async function handleExport() {
    setError("");
    setNotice("");
    setExporting(true);
    try {
      const rendered = await renderExport({
        format,
        title: documentTitle.trim() || title,
        content,
        sheets,
        slides,
        style: supportsStyle ? style : undefined,
      });
      const result = await saveExportFile(rendered);
      const message = `已导出 ${rendered.name}（${result.location}）`;
      setNotice(message);
      onExported?.(message);
    } catch (exportError) {
      setError(
        exportError instanceof Error
          ? exportError.message
          : "导出失败，请稍后重试。",
      );
    } finally {
      setExporting(false);
    }
  }

  function alignButtons(
    value: ExportAlign,
    onChange: (align: ExportAlign) => void,
    allowJustify: boolean,
    label: string,
  ) {
    const options: ExportAlign[] = allowJustify
      ? ["left", "center", "right", "justify"]
      : ["left", "center", "right"];
    return (
      <div>
        <p className="mb-1.5 text-[11px] text-muted">{label}</p>
        <div className="inline-flex rounded-xl border border-line bg-canvas p-0.5">
          {options.map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => onChange(option)}
              aria-pressed={value === option}
              className={clsx(
                "h-8 rounded-lg px-2.5 text-[11px] font-medium transition",
                value === option
                  ? "bg-accent text-white shadow-sm"
                  : "text-muted hover:text-ink",
              )}
            >
              {alignLabel(option)}
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <Modal
      open={open}
      title={`导出为 ${FORMAT_LABELS[format] ?? format}`}
      onClose={onClose}
      className="!w-[min(96vw,64rem)]"
    >
      <div className="grid gap-4 p-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] sm:p-5">
        <div className="space-y-4">
          <label className="block">
            <span className="mb-1.5 block text-[11px] text-muted">文档标题</span>
            <input
              value={documentTitle}
              onChange={(event) => setDocumentTitle(event.target.value)}
              placeholder={title || "Lume 导出"}
              className="h-10 w-full rounded-xl border border-line bg-canvas px-3 text-sm text-ink outline-none focus:border-accent/50 focus:ring-2 focus:ring-accent/20"
            />
          </label>

          {supportsStyle ? (
            <div className="space-y-3 rounded-2xl border border-line bg-canvas/50 p-3">
              <div className="flex flex-wrap gap-4">
                {alignButtons(titleAlign, setTitleAlign, format === "docx", "标题对齐")}
                {alignButtons(bodyAlign, setBodyAlign, format === "docx", "正文对齐")}
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="block sm:col-span-3">
                  <span className="mb-1.5 block text-[11px] text-muted">正文字体</span>
                  <Select
                    value={fontFamily}
                    onChange={setFontFamily}
                    options={FONT_OPTIONS.map((option) => ({
                      value: option,
                      label: option || "默认字体",
                    }))}
                    ariaLabel="正文字体"
                    title="正文字体"
                    className="h-9 bg-surface text-xs"
                  />
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-[11px] text-muted">正文字号</span>
                  <Select
                    value={String(fontSizePt)}
                    onChange={(value) => setFontSizePt(Number(value))}
                    options={BODY_SIZES.map((size) => ({
                      value: String(size),
                      label: `${size} pt${size === 12 ? "（小四）" : size === 10.5 ? "（五号）" : ""}`,
                    }))}
                    ariaLabel="正文字号"
                    title="正文字号"
                    className="h-9 bg-surface text-xs"
                  />
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-[11px] text-muted">标题字号</span>
                  <Select
                    value={String(titleFontSizePt)}
                    onChange={(value) => setTitleFontSizePt(Number(value))}
                    options={TITLE_SIZES.map((size) => ({
                      value: String(size),
                      label: `${size} pt`,
                    }))}
                    ariaLabel="标题字号"
                    title="标题字号"
                    className="h-9 bg-surface text-xs"
                  />
                </label>
              </div>
              {format === "pdf" ? (
                <p className="text-[10px] leading-5 text-faint">
                  已安装「办公文件（LibreOffice）」插件时 PDF 经插件精排导出；未安装时使用本机基础排版（支持对齐与字号）。
                </p>
              ) : null}
            </div>
          ) : (
            <p className="rounded-xl border border-line bg-canvas/60 px-3 py-2 text-[11px] leading-5 text-faint">
              该格式不支持标题/正文字体、字号与对齐样式；导出前仍可在这里预览内容。
            </p>
          )}

          {notice ? (
            <p className="flex items-start gap-1.5 rounded-xl bg-emerald-500/10 px-3 py-2 text-[12px] leading-5 text-emerald-700 dark:text-emerald-400">
              <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {notice}
            </p>
          ) : null}
          {error ? (
            <p className="flex items-start gap-1.5 rounded-xl bg-danger/10 px-3 py-2 text-[12px] leading-5 text-danger" role="alert">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {error}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 rounded-xl border border-line px-4 text-xs font-medium text-muted transition hover:text-ink"
            >
              取消
            </button>
            <button
              type="button"
              onClick={() => void handleExport()}
              disabled={exporting}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-accent px-4 text-xs font-medium text-white transition hover:bg-accent-strong disabled:opacity-60"
            >
              {exporting ? (
                <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              导出
            </button>
          </div>
        </div>

        <div className="min-w-0">
          <p className="mb-1.5 text-[11px] text-muted">效果预览</p>
          <div className="max-h-[58dvh] overflow-auto rounded-2xl border border-line bg-canvas p-3">
            <div className="mx-auto min-h-[24rem] w-full max-w-[36rem] bg-white px-6 py-6 text-black shadow-sm">
              {format === "pptx" ? (
                <div className="flex min-h-[20rem] flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-neutral-300 p-6">
                  <h3
                    className="w-full font-bold"
                    style={{
                      fontFamily: previewFont,
                      fontSize: titleFontSizePt * 1.6,
                      textAlign: titleAlign,
                    }}
                  >
                    {documentTitle || title || "演示文稿"}
                  </h3>
                  <div
                    className="w-full space-y-1"
                    style={{
                      fontFamily: previewFont,
                      fontSize: fontSizePt * 1.5,
                      textAlign: bodyAlign,
                    }}
                  >
                    {lines.slice(1).map((line, index) => (
                      <p key={index}>{line}</p>
                    ))}
                  </div>
                </div>
              ) : (
                <>
                  {documentTitle ? (
                    <h3
                      className="mb-4 break-words font-bold"
                      style={{
                        fontFamily: previewFont,
                        fontSize: titleFontSizePt * 1.333,
                        textAlign: titleAlign,
                      }}
                    >
                      {documentTitle}
                    </h3>
                  ) : null}
                  <div
                    className="space-y-1.5 break-words"
                    style={{
                      fontFamily: previewFont,
                      fontSize: fontSizePt * 1.333,
                      textAlign: bodyAlign,
                      lineHeight: 1.65,
                    }}
                  >
                    {lines.length > 0 ? (
                      lines.map((line, index) =>
                        line.trim() ? (
                          <p key={index}>{line}</p>
                        ) : (
                          <div key={index} className="h-3" />
                        ),
                      )
                    ) : (
                      <p className="text-neutral-400">没有可预览的内容</p>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
          <p className="mt-1.5 text-[10px] leading-5 text-faint">
            此处为近似效果预览；最终排版由对应导出引擎生成。
          </p>
        </div>
      </div>
    </Modal>
  );
}
