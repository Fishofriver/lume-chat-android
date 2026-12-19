"use client";

import {
  Children,
  isValidElement,
  memo,
  useMemo,
  useEffect,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type ReactElement,
  type ReactNode,
} from "react";
import { Check, Copy, X } from "lucide-react";
import { createPortal } from "react-dom";
import ReactMarkdown, {
  defaultUrlTransform,
  type Components,
  type ExtraProps,
} from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import rehypeKatex from "rehype-katex";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";

import { copyText } from "@/lib/client/storage";
import { useBackHandler } from "@/lib/client/back";
import { normalizeMarkdownContent } from "@/lib/markdown-math";

const sanitizeSchema = {
  ...defaultSchema,
  attributes: {
    ...defaultSchema.attributes,
    code: [
      ...(defaultSchema.attributes?.code ?? []),
      ["className", /^language-/, /^math-/],
    ],
  },
};

function extractText(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(extractText).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) return extractText(node.props.children);
  return "";
}

function CodeBlock({
  children,
  node: _node,
  className: preClassName,
  ...props
}: ComponentPropsWithoutRef<"pre"> & ExtraProps) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const codeElement = Children.toArray(children).find(
    (child): child is ReactElement<{ className?: string; children?: ReactNode }> =>
      isValidElement<{ className?: string; children?: ReactNode }>(child),
  );

  const rawLanguage = codeElement?.props.className ?? "";
  const languageMatch = /language-([\w.+#-]+)/.exec(rawLanguage);
  const language = languageMatch?.[1] ?? "text";
  const rawCode = extractText(codeElement?.props.children ?? children).replace(/\n$/, "");

  async function handleCopy() {
    const ok = await copyText(rawCode);
    if (!ok) return;
    setCopied(true);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div className="my-4 overflow-hidden rounded-2xl border border-white/10 bg-[#0c0e14] text-slate-100 shadow-sm">
      <div className="flex items-center justify-between gap-2 border-b border-white/10 px-3.5 py-2">
        <span className="font-mono text-[11px] font-medium uppercase tracking-[0.12em] text-slate-400">
          {language}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          aria-label={copied ? "代码已复制" : "复制代码"}
          className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[11px] text-slate-400 transition hover:bg-white/10 hover:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-300"
        >
          {copied ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
          <span>{copied ? "已复制" : "复制"}</span>
        </button>
      </div>
      <pre
        {...props}
        className={`overflow-x-auto p-4 text-[13px] leading-6 ${
          preClassName ?? ""
        }`}
      >
        {children}
      </pre>
    </div>
  );
}

const markdownComponents: Components = {
  pre: CodeBlock,
  a: ({ node: _node, href, children, ...props }) => {
    const external = Boolean(href && /^https?:\/\//i.test(href));
    return (
      <a
        href={href}
        {...props}
        {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      >
        {children}
      </a>
    );
  },
  table: ({ node: _node, children, ...props }) => (
    <div className="my-4 w-full overflow-x-auto">
      <table {...props} className="w-full border-collapse text-left text-sm">
        {children}
      </table>
    </div>
  ),
};

export const Markdown = memo(function Markdown({
  content,
  className,
}: {
  content: string;
  className?: string;
}) {
  const normalizedContent = normalizeMarkdownContent(content);
  const [preview, setPreview] = useState<{ src: string; alt: string } | null>(null);
  useBackHandler(() => {
    setPreview(null);
  }, Boolean(preview));
  const components = useMemo<Components>(
    () => ({
      ...markdownComponents,
      img: ({ node: _node, src, alt, ...props }) => {
        if (typeof src !== "string" || !src) return null;
        const label = typeof alt === "string" && alt ? alt : "图片";
        return (
          <button
            type="button"
            onClick={() => setPreview({ src, alt: label })}
            aria-label={`查看图片 ${label}`}
            className="my-3 block max-w-full cursor-zoom-in rounded-xl border border-line text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {/* Remote images can leak an IP address via the Referer header; do
                not send one, and load lazily. The sanitizer already limited
                protocols to safe schemes. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={src}
              alt={label}
              {...props}
              loading="lazy"
              referrerPolicy="no-referrer"
              className="max-w-full rounded-xl border border-line"
            />
          </button>
        );
      },
    }),
    [],
  );
  return (
    <>
      <div className={`markdown text-[15px] leading-7 text-ink ${className ?? ""}`}>
        <ReactMarkdown
          remarkPlugins={[remarkGfm, remarkMath]}
          rehypePlugins={[
            [rehypeSanitize, sanitizeSchema],
            [rehypeKatex, { throwOnError: false, strict: false }],
            [rehypeHighlight, { detect: false, ignoreMissing: true }],
          ]}
          urlTransform={defaultUrlTransform}
          skipHtml
          components={components}
        >
          {normalizedContent}
        </ReactMarkdown>
      </div>
      {preview && typeof document !== "undefined"
        ? createPortal(
            <div
              className="fixed inset-0 z-[100] flex flex-col bg-black/95"
              role="dialog"
              aria-modal="true"
              aria-label={preview.alt}
              onClick={() => setPreview(null)}
            >
              <div className="flex items-center justify-between gap-3 px-4 pb-2 pt-[max(0.75rem,env(safe-area-inset-top))] text-white">
                <span className="min-w-0 truncate text-sm">{preview.alt}</span>
                <button
                  type="button"
                  onClick={() => setPreview(null)}
                  aria-label="关闭图片预览"
                  className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/10 text-white transition hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              <div className="flex min-h-0 flex-1 items-center justify-center p-4">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={preview.src}
                  alt={preview.alt}
                  className="max-h-full max-w-full object-contain"
                  onClick={(event) => event.stopPropagation()}
                />
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
});
