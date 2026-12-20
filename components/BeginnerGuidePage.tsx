"use client";

import { useState } from "react";
import {
  FileText,
  Image,
  MessageSquare,
  Settings,
  ShieldCheck,
} from "lucide-react";

import { FullScreenPage } from "@/components/FullScreenPage";

interface BeginnerGuidePageProps {
  onClose: () => void;
  zIndex?: number;
}

const PAGES = [
  {
    icon: Settings,
    title: "配置模型，开始对话",
    items: [
      "设置 → 模型与服务商：添加服务商名称、接口地址（通常以 /v1 结尾）、API Key 和模型 ID。",
      "API Key 只加密保存在本机（Android Keystore），不会写入页面存储或导出文件。",
      "输入消息开始对话；回形针可添加图片、文件或拍照；模型/推理强度可在输入栏下方随时切换。",
      "消息开头输入 /技能名 可调用技能；回复支持重新生成、继续、分支，也可「总结为技能」。",
    ],
  },
  {
    icon: Image,
    title: "生图与生视频",
    items: [
      "先选择生图/生视频模型并填写需求；生图和生视频的「用对话模型优化提示词」开关各自独立。",
      "开启后先由对话模型改写提示词并停留在页面内确认区，不会立即调用生图/生视频模型。",
      "可直接编辑当前提示词，或在下方继续输入修改意见让对话模型多轮调整；手动修改会作为后续基础。",
      "点「确认并生成」才提交最终提示词；点「取消」放弃本次生成并恢复原始输入。",
    ],
  },
  {
    icon: FileText,
    title: "文档、公式与插件",
    items: [
      "导出支持 Word / Excel / PowerPoint / PDF / Markdown / TXT / CSV，并可设置对齐、字体与字号。",
      "富排版（公式、彩色文字/高亮、表格、图片、目录、页码等）和 Office 预览依赖「办公文件 (LibreOffice)」插件及「虚拟运行环境」。",
      "插件页可安装、启用/停用插件、选择本地 .zip 安装或开启自动更新；侧栏「文件」可统一预览、分享和清理缓存。",
    ],
  },
  {
    icon: ShieldCheck,
    title: "隐私、数据与更新",
    items: [
      "对话、技能、媒体和设置保存在本机；「关于与更新」可导出/导入备份（不含 API Key）和脱敏诊断日志。",
      "「权限」可查看审计日志、授权本地目录、一键撤销授权、调整读写询问策略。",
      "「外观与界面」支持字号缩放与隐私模式（隐藏会话标题）。",
      "「关于与更新」可检查/下载/校验并安装新版；应用不会静默下载或自动安装。",
    ],
  },
];

export function BeginnerGuidePage({ onClose, zIndex = 130 }: BeginnerGuidePageProps) {
  const [page, setPage] = useState(0);
  const total = PAGES.length;
  const current = PAGES[page];
  const Icon = current.icon;
  const isLast = page === total - 1;

  return (
    <FullScreenPage
      title="新手使用说明"
      onClose={onClose}
      zIndex={zIndex}
      right={
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg px-2 py-1.5 text-xs font-medium text-muted transition hover:bg-surface-2 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          跳过
        </button>
      }
    >
      <div className="mx-auto flex min-h-full w-full max-w-xl flex-col px-4 pb-6 pt-5">
        <div className="flex items-center justify-between text-[11px] text-faint">
          <span>
            第 {page + 1} / {total} 页
          </span>
          <span>约 1 分钟看完</span>
        </div>
        <div className="mt-2 flex gap-1.5" aria-hidden="true">
          {PAGES.map((item, index) => (
            <span
              key={item.title}
              className={`h-1 flex-1 rounded-full transition-colors ${
                index <= page ? "bg-accent" : "bg-line"
              }`}
            />
          ))}
        </div>

        <div className="flex flex-1 flex-col justify-center py-8">
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-accent-soft text-accent">
            <Icon className="h-7 w-7" aria-hidden="true" />
          </span>
          <h2 className="mt-5 text-2xl font-semibold text-ink">{current.title}</h2>
          <ul className="mt-5 space-y-3">
            {current.items.map((line, index) => (
              <li key={index} className="flex gap-2.5 text-sm leading-6 text-muted">
                <span
                  className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent"
                  aria-hidden="true"
                />
                <span>{line}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="mt-auto flex items-center justify-between gap-3 pt-4">
          <button
            type="button"
            onClick={() => setPage((value) => Math.max(0, value - 1))}
            disabled={page === 0}
            className="rounded-xl border border-line px-4 py-2.5 text-sm font-medium text-ink transition hover:bg-surface-2 disabled:invisible"
          >
            上一页
          </button>
          <button
            type="button"
            onClick={() => (isLast ? onClose() : setPage((value) => value + 1))}
            className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-5 py-2.5 text-sm font-medium text-white transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {isLast ? "开始使用" : "下一页"}
          </button>
        </div>
        <p className="mt-3 text-center text-[11px] text-faint">
          可随时在「设置 → 关于与更新 → 使用说明」重新查看
        </p>
      </div>
    </FullScreenPage>
  );
}
