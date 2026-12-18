"use client";

import { Boxes, FileText, Puzzle } from "lucide-react";

import { FullScreenPage } from "@/components/FullScreenPage";

interface PluginsPageProps {
  onClose: () => void;
}

const PLUGINS = [
  {
    id: "runtime",
    name: "虚拟运行环境",
    summary: "PRoot + Ubuntu Linux 运行环境，为需要命令行工具的能力提供独立的虚拟系统。",
    details: "独立插件，可单独下载、启用和更新；用于运行办公转换等本地工具，不依赖远程服务器。",
    icon: Boxes,
    tag: "计划中",
  },
  {
    id: "libreoffice",
    name: "办公文件（LibreOffice）",
    summary: "使用 LibreOffice 进行复杂 Office 文档的读取与格式转换，例如 .doc/.docx/.xls/.xlsx/.ppt/.pptx 转 PDF 或生成复杂排版文档。",
    details: "依赖「虚拟运行环境」插件；两者分别安装、分别更新。",
    icon: FileText,
    tag: "计划中 · 依赖虚拟运行环境",
  },
];

export function PluginsPage({ onClose }: PluginsPageProps) {
  return (
    <FullScreenPage title="插件" onClose={onClose}>
      <div className="mx-auto w-full max-w-2xl px-4 py-5">
        <div className="mb-4 rounded-2xl border border-line/70 bg-surface/70 px-4 py-3 text-xs leading-5 text-muted">
          Lume 的插件用于扩展本机能力。插件会按需安装和启用，后续可在本页管理下载、更新与开关。
        </div>
        <div className="space-y-3">
          {PLUGINS.map((plugin) => {
            const Icon = plugin.icon;
            return (
              <section
                key={plugin.id}
                className="rounded-2xl border border-line/70 bg-surface px-4 py-4 shadow-sm"
              >
                <div className="flex items-start gap-3">
                  <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-sm font-semibold text-ink">{plugin.name}</h2>
                      <span className="rounded-full bg-black/[0.05] px-2 py-0.5 text-[10px] text-muted dark:bg-white/[0.08]">
                        {plugin.tag}
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs leading-5 text-muted">{plugin.summary}</p>
                    <p className="mt-1 text-[11px] leading-4 text-faint">{plugin.details}</p>
                  </div>
                </div>
              </section>
            );
          })}
          <div className="flex items-start gap-2 rounded-2xl border border-dashed border-line bg-transparent px-4 py-3 text-[11px] leading-5 text-faint">
            <Puzzle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            插件能力将在后续阶段接入；当前页面仅展示计划中的插件。
          </div>
        </div>
      </div>
    </FullScreenPage>
  );
}
