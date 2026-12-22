import { APP_VERSION, DEBUG_STAGE } from "@/lib/client/app-info";
import { compareVersions } from "@/lib/client/update";

/** Last app version whose update notes have been shown (or skipped) on this device. */
const RELEASE_KEY = "lume.whats-new.version";
export const WHATS_NEW_STORAGE_KEY = DEBUG_STAGE ? `${RELEASE_KEY}.${APP_VERSION}.${DEBUG_STAGE}` : RELEASE_KEY;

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
  {
    version: "1.2.0",
    title: "从 v1.1.1 到 v1.2.0",
    highlights: [
      "长对话与流式回复更顺畅。会话按变更增量保存，改进旧数据迁移、存储恢复和停止生成后的收尾。",
      "模型可按服务商与用途管理，支持搜索、批量分类和手动覆盖能力。对话输入栏可选模型支持的推理档位。",
      "对话加号菜单汇集附件、技能与计划模式。确认整份计划后按顺序执行，保留权限审批，支持暂停、继续和取消。",
      "生视频支持 MiniMax、火山方舟、可灵、阿里云百炼、PixVerse 和 Vidu。可按型号从本机选首尾帧或参考图。",
      "输入栏为内容腾出更多空间。图片预览支持缩放和拖动，侧栏可直接新建对话、生图或生视频。",
      "新增冷启动动画，可在「外观与界面」关闭。未看过新手说明的用户会收到一次可跳过的提示。",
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
    const staged = window.localStorage.getItem(WHATS_NEW_STORAGE_KEY);
    const release = window.localStorage.getItem(RELEASE_KEY);
    if (DEBUG_STAGE && staged === null && normalizeVersion(release) === APP_VERSION) return null;
    return normalizeVersion(staged ?? release);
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
