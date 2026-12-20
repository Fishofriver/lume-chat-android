import { APP_VERSION } from "@/lib/client/app-info";
import { compareVersions } from "@/lib/client/update";

/** Last app version whose update notes have been shown (or skipped) on this device. */
export const WHATS_NEW_STORAGE_KEY = "lume.whats-new.version";

export interface ReleaseHighlight {
  version: string;
  title: string;
  highlights: string[];
}

/**
 * Short, user-facing summaries shown once after an app update. Keep entries
 * ordered by version; older entries are used when several versions are skipped.
 */
export const RELEASE_HIGHLIGHTS: ReleaseHighlight[] = [
  {
    version: "1.1.1",
    title: "本次更新",
    highlights: [
      "新手使用说明：设置 → 关于与更新 可随时查看上手指南。",
      "更新后首次打开会弹出简版更新日志；新安装仍从隐私与权限引导开始。",
      "对话首页：Logo 完整显示，建议改为紧凑四宫格，点击只填入输入框不直接发送。",
      "看图更稳：自动识别 DeepSeek、MiniMax M4 等视觉能力，支持多模型回退与协议拒绝重试。",
      "长思考、长回复：移除固定输出上限，达到模型上限后自动续写并合并。",
      "生图/生视频：提示词确认区支持手动编辑与多轮修改；两个模式的优化开关各自独立并分别与设置同步。",
      "LibreOffice 富文档：公式、彩色文字/高亮、粗斜体、上下标、表格、图片、目录与页码。",
      "插件支持单独启用/停用；设置新增权限审计、隐私模式与字号缩放。",
      "设置「归档与媒体」：修复媒体库操作栏溢出，图片/视频缩略图支持点击全屏预览。",
    ],
  },
];

function normalizeVersion(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim().replace(/^v/i, "");
  return /^\d+(?:\.\d+){0,2}$/.test(trimmed) ? trimmed : null;
}

export function loadLastSeenVersion(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return normalizeVersion(window.localStorage.getItem(WHATS_NEW_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function saveLastSeenVersion(version: string = APP_VERSION): void {
  if (typeof window === "undefined") return;
  const normalized = normalizeVersion(version) ?? version;
  try {
    window.localStorage.setItem(WHATS_NEW_STORAGE_KEY, normalized);
  } catch {
    /* If storage is unavailable, notes may appear again next launch. */
  }
}

/**
 * Release notes whose versions fall in (previousVersion, currentVersion].
 * A missing previous version means the device predates this feature, so all
 * summaries up to the current version are returned.
 */
export function getReleaseHighlights(
  previousVersion: string | null | undefined,
  currentVersion: string = APP_VERSION,
): ReleaseHighlight[] {
  const current = normalizeVersion(currentVersion);
  if (!current) return [];
  const previous = normalizeVersion(previousVersion);
  return RELEASE_HIGHLIGHTS.filter(
    (entry) =>
      compareVersions(entry.version, current) <= 0 &&
      (previous === null || compareVersions(entry.version, previous) > 0),
  ).sort((a, b) => compareVersions(a.version, b.version));
}

/**
 * Decide what (if anything) to show on launch. Fresh installs are covered by
 * onboarding instead of an update dialog; existing installs see the notes once
 * per app version.
 */
export function resolveWhatsNew(
  previousVersion: string | null | undefined,
  onboardingCompleted: boolean,
  currentVersion: string = APP_VERSION,
): ReleaseHighlight[] {
  if (!onboardingCompleted) return [];
  if (previousVersion && normalizeVersion(previousVersion) === normalizeVersion(currentVersion)) {
    return [];
  }
  return getReleaseHighlights(previousVersion, currentVersion);
}
