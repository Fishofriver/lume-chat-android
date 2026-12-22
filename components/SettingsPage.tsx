"use client";


import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Archive,
  BatteryCharging,
  Bell,
  BookOpen,
  CheckCircle2,
  Cpu,
  Download,
  EyeOff,
  ExternalLink,
  FileText,
  FolderOpen,
  FolderPlus,
  Info,
  Maximize2,
  Palette,
  Play,
  RefreshCw,
  Share2,
  ShieldCheck,
  ShieldOff,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Trash2,
  Upload,
  XCircle,
} from "lucide-react";
import { clsx } from "clsx";

import {
  FullScreenPage,
  type PageSwipeController,
} from "@/components/FullScreenPage";
import { ModelSelect } from "@/components/ModelSelect";
import { ProviderManager } from "@/components/ProviderManager";
import { Select } from "@/components/Select";
import { MediaPreviewOverlay } from "@/components/MediaPreviewOverlay";
import { useConfirmation } from "@/components/ConfirmDialog";
import { findSelectedModel } from "@/lib/model-selection";
import { APP_AUTHOR, APP_VERSION, DEFAULT_UPDATE_SOURCE, UPDATE_CHANNEL_OPTIONS } from "@/lib/client/app-info";
import { CLIENT_CONFIG } from "@/lib/client/config";
import {
  CONTEXT_WINDOW_OPTIONS,
  normalizeContextWindow,
} from "@/lib/client/context";
import { exportDiagnosticReport, logDiagnosticError } from "@/lib/client/diagnostics";
import {
  AUDIT_KIND_LABELS,
  clearAuditLog,
  exportAuditLog,
  loadAuditLog,
  logAudit,
  type AuditEntry,
} from "@/lib/client/audit";
import {
  addUpdateProgressListener,
  cancelUpdateDownload,
  downloadUpdate,
  getLaunchAnimation,
  installUpdate,
  openSystemSettings,
  setLaunchAnimation,
  type UpdateProgress,
} from "@/lib/client/shell";
import { formatByteSize } from "@/lib/client/extensions";
import { REPLY_STYLE_OPTIONS } from "@/lib/client/presets";
import { ReasoningControls } from "@/components/ChatModelPicker";
import { saveMediaToDownloads } from "@/lib/client/media-service";
import {
  loadMediaPromptAssist,
  saveMediaPromptAssist,
  subscribeMediaPromptAssist,
} from "@/lib/client/media-prefs";
import {
  getBatteryOptimizationStatus,
  getSystemGestureInsets,
  requestNotificationPermission,
} from "@/lib/client/shell";
import {
  useHorizontalSwipe,
  ZERO_GESTURE_INSETS,
  type GestureInsets,
  type SwipeEndInfo,
  type SwipeInfo,
} from "@/lib/client/use-swipe-gesture";
import { mediaFileDisplayName, shareMediaFile } from "@/lib/client/media-library";
import { checkForUpdate, isNewerVersion, saveUpdateInfo, type UpdateInfo } from "@/lib/client/update";
import type {
  AuthorizedDirectory,
  Conversation,
  MediaLibraryItem,
  ModelsResponse,
  PermissionPolicy,
  Settings,
} from "@/lib/types";

export type SettingsGroup =
  | "appearance"
  | "models"
  | "presets"
  | "archive"
  | "permissions"
  | "about";

interface SettingsPageProps {
  onClose: () => void;
  zIndex?: number;
  initialGroup?: SettingsGroup;
  settings: Settings;
  onChange: (patch: Partial<Settings>) => void;
  modelsInfo: ModelsResponse | null;
  loadingModels: boolean;
  isDesktop: boolean;
  viewportLocked: boolean;
  updateInfo: UpdateInfo | null;
  updateAvailable: boolean;
  onUpdateInfo: (info: UpdateInfo) => void;
  onProvidersChanged: () => void | Promise<void>;
  conversations: Conversation[];
  mediaLibrary: MediaLibraryItem[];
  skillsCount: number;
  onOpenSkills: () => void;
  onRestoreConversation: (id: string) => void;
  onDeleteConversation: (id: string) => void;
  onDeleteMediaItem: (id: string) => void;
  onClearMediaLibrary: () => void;
  directories: AuthorizedDirectory[];
  onPickDirectory: () => Promise<void>;
  onRemoveDirectory: (uri: string) => void;
  onVerifyDirectories: () => Promise<void>;
  onRevokeAllAuthorizations?: () => void | Promise<void>;
  onReplayOnboarding?: () => void;
  onOpenGuide?: () => void;
  onExportBackup?: () => void | Promise<void>;
  onImportBackup?: () => void | Promise<void>;
}

const GROUPS: Array<{ id: SettingsGroup; label: string; icon: typeof Palette }> = [
  { id: "appearance", label: "外观与界面", icon: Palette },
  { id: "models", label: "模型与服务商", icon: Cpu },
  { id: "presets", label: "Lume 预设", icon: SlidersHorizontal },
  { id: "archive", label: "归档与媒体", icon: Archive },
  { id: "permissions", label: "权限", icon: ShieldCheck },
  { id: "about", label: "关于与更新", icon: Info },
];

const POLICY_OPTIONS: Array<{ value: PermissionPolicy; label: string }> = [
  { value: "ask", label: "每次询问" },
  { value: "always", label: "始终允许" },
  { value: "deny", label: "禁止" },
];

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section>
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-[0.12em] text-faint">
        {title}
      </h3>
      {children}
    </section>
  );
}

function LaunchAnimationSetting() {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    void getLaunchAnimation().then((value) => {
      if (active) setEnabled(value);
    });
    return () => { active = false; };
  }, []);

  if (enabled === null) return null;

  async function toggle(next: boolean) {
    setSaving(true);
    setError(false);
    try {
      await setLaunchAnimation(next);
      setEnabled(next);
    } catch {
      setError(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Section title="启动动画">
      <div className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-surface px-3.5 py-3">
        <div className="min-w-0">
          <p className="text-[13px] font-medium text-ink">播放启动动画</p>
          <p id="launch-animation-description" className="mt-1 text-[11px] leading-5 text-muted">
            仅在应用冷启动时播放，约 5 秒。从后台返回时不播放。
          </p>
          {error ? <p role="alert" className="mt-1 text-[11px] text-danger">保存失败，请重试。</p> : null}
        </div>
        <button
          type="button"
          role="switch"
          aria-label="播放启动动画"
          aria-describedby="launch-animation-description"
          aria-checked={enabled}
          disabled={saving}
          onClick={() => void toggle(!enabled)}
          className={clsx(
            "relative h-6 w-11 shrink-0 rounded-full transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-60",
            enabled ? "bg-accent" : "bg-line",
          )}
        >
          <span className={clsx(
            "absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-transform",
            enabled ? "translate-x-5" : "translate-x-0",
          )} />
        </button>
      </div>
    </Section>
  );
}

export function SettingsPage({
  onClose,
  zIndex,
  initialGroup = "appearance",
  settings,
  onChange,
  modelsInfo,
  loadingModels,
  isDesktop,
  viewportLocked,
  updateInfo,
  updateAvailable,
  onUpdateInfo,
  onProvidersChanged,
  conversations,
  mediaLibrary,
  skillsCount,
  onOpenSkills,
  onRestoreConversation,
  onDeleteConversation,
  onDeleteMediaItem,
  onClearMediaLibrary,
  directories,
  onPickDirectory,
  onRemoveDirectory,
  onVerifyDirectories,
  onRevokeAllAuthorizations,
  onReplayOnboarding,
  onOpenGuide,
  onExportBackup,
  onImportBackup,
}: SettingsPageProps) {
  const { ask, dialog } = useConfirmation();
  const [group, setGroup] = useState<SettingsGroup>(initialGroup);
  const [tabMotion, setTabMotion] = useState<"next" | "previous" | null>(null);
  const [gestureInsets, setGestureInsets] = useState<GestureInsets>(ZERO_GESTURE_INSETS);
  const [checking, setChecking] = useState(false);
  const [checkMessage, setCheckMessage] = useState("");
  const [exportingDiagnostics, setExportingDiagnostics] = useState(false);
  const [diagnosticsMessage, setDiagnosticsMessage] = useState("");
  const [mediaNotice, setMediaNotice] = useState("");
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupNotice, setBackupNotice] = useState("");
  const [mediaFilter, setMediaFilter] = useState<"all" | "image" | "video">("all");
  const [previewMedia, setPreviewMedia] = useState<MediaLibraryItem | null>(null);
  const [directoryBusy, setDirectoryBusy] = useState(false);
  const [directoryNotice, setDirectoryNotice] = useState("");
  const [systemNotice, setSystemNotice] = useState("");
  const [batteryIgnoring, setBatteryIgnoring] = useState<boolean | null>(null);
  const [auditEntries, setAuditEntries] = useState<AuditEntry[]>([]);
  const [auditBusy, setAuditBusy] = useState(false);
  const [auditNotice, setAuditNotice] = useState("");
  const [mediaPromptAssist, setMediaPromptAssist] = useState<Record<"image" | "video", boolean>>(
    () => ({ image: loadMediaPromptAssist("image"), video: loadMediaPromptAssist("video") }),
  );
  const [updateDownloading, setUpdateDownloading] = useState(false);
  const [updateProgress, setUpdateProgress] = useState<UpdateProgress | null>(null);
  const [updateFilePath, setUpdateFilePath] = useState("");
  const updateFilePathRef = useRef("");
  const [updateNotice, setUpdateNotice] = useState("");
  const [updateError, setUpdateError] = useState("");
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const groupIndex = Math.max(
    0,
    GROUPS.findIndex((item) => item.id === group),
  );

  const tabScrollRef = useRef<HTMLDivElement>(null);
  const tabTrackRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const indicatorRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const pageSwipeRef = useRef<PageSwipeController | null>(null);
  const dragModeRef = useRef<"tabs" | "page" | null>(null);
  const tabDragRef = useRef<{
    from: { left: number; width: number };
    to: { left: number; width: number };
    dir: 1 | -1;
    width: number;
    startScroll: number;
    targetScroll: number;
  } | null>(null);
  const settleTimerRef = useRef<number | null>(null);
  const firstTabLayoutRef = useRef(true);

  function getTabRect(index: number): { left: number; width: number } | null {
    const item = GROUPS[index];
    if (!item) return null;
    const button = tabRefs.current[item.id];
    if (!button) return null;
    return { left: button.offsetLeft, width: button.offsetWidth };
  }

  function clearSettleTimer() {
    if (settleTimerRef.current !== null) {
      window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
  }

  function clearContentInline() {
    const content = contentRef.current;
    if (!content) return;
    content.style.removeProperty("transition");
    content.style.removeProperty("will-change");
    content.style.removeProperty("transform");
    content.style.removeProperty("animation");
    content.style.removeProperty("opacity");
  }

  function clearTabColors() {
    for (const button of Object.values(tabRefs.current)) {
      button?.style.removeProperty("color");
    }
  }

  function moveIndicator(index: number, animate: boolean) {
    const indicator = indicatorRef.current;
    const rect = getTabRect(index);
    if (!indicator || !rect) return;
    if (animate) {
      indicator.style.removeProperty("transition");
    } else {
      indicator.style.transition = "none";
    }
    indicator.style.width = `${rect.width}px`;
    indicator.style.transform = `translateX(${rect.left}px)`;
    indicator.style.opacity = "1";
    if (!animate) {
      requestAnimationFrame(() => {
        indicator.style.removeProperty("transition");
      });
    }
  }

  function centeredScrollLeft(index: number): number | null {
    const scroll = tabScrollRef.current;
    const item = GROUPS[index];
    if (!scroll || !item) return null;
    const button = tabRefs.current[item.id];
    if (!button) return null;
    const scrollRect = scroll.getBoundingClientRect();
    const buttonRect = button.getBoundingClientRect();
    const currentCenter =
      buttonRect.left - scrollRect.left + scroll.scrollLeft + buttonRect.width / 2;
    const target = currentCenter - scroll.clientWidth / 2;
    const max = Math.max(0, scroll.scrollWidth - scroll.clientWidth);
    return Math.max(0, Math.min(max, target));
  }

  function centerTab(index: number, animate: boolean) {
    const scroll = tabScrollRef.current;
    const clamped = centeredScrollLeft(index);
    if (!scroll || clamped === null) return;
    const reduced =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (animate && !reduced) {
      scroll.scrollTo({ left: clamped, behavior: "smooth" });
    } else {
      scroll.scrollLeft = clamped;
    }
  }

  useLayoutEffect(() => {
    const animate = !firstTabLayoutRef.current;
    const run = () => {
      clearContentInline();
      clearTabColors();
      moveIndicator(groupIndex, animate);
      centerTab(groupIndex, animate);
      firstTabLayoutRef.current = false;
    };
    if (animate) {
      const frame = requestAnimationFrame(run);
      return () => cancelAnimationFrame(frame);
    }
    run();
  }, [groupIndex]);

  useEffect(() => {
    const onResize = () => {
      moveIndicator(groupIndex, false);
      centerTab(groupIndex, false);
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [groupIndex]);

  useEffect(() => {
    let alive = true;
    const refresh = () => {
      void getSystemGestureInsets().then((next) => {
        if (alive) setGestureInsets(next);
      });
    };
    refresh();
    window.addEventListener("resize", refresh);
    window.addEventListener("orientationchange", refresh);
    return () => {
      alive = false;
      window.removeEventListener("resize", refresh);
      window.removeEventListener("orientationchange", refresh);
    };
  }, []);

  useEffect(
    () => () => {
      clearSettleTimer();
    },
    [],
  );

  function selectGroup(next: SettingsGroup) {
    const nextIndex = GROUPS.findIndex((item) => item.id === next);
    if (nextIndex < 0 || nextIndex === groupIndex) return;
    clearSettleTimer();
    setTabMotion(nextIndex > groupIndex ? "next" : "previous");
    setGroup(next);
    setCheckMessage("");
    setMediaNotice("");
  }
  useEffect(() => {
    if (group !== "permissions") return;
    let cancelled = false;
    void getBatteryOptimizationStatus()
      .then((status) => {
        if (!cancelled) setBatteryIgnoring(status.ignoring);
      })
      .catch(() => {
        if (!cancelled) setBatteryIgnoring(null);
      });
    return () => {
      cancelled = true;
    };
  }, [group]);

  useEffect(() => {
    if (group === "permissions") setAuditEntries(loadAuditLog());
  }, [group]);

  useEffect(() => {
    setMediaPromptAssist({ image: loadMediaPromptAssist("image"), video: loadMediaPromptAssist("video") });
    return subscribeMediaPromptAssist((mode, enabled) => {
      setMediaPromptAssist((previous) => ({ ...previous, [mode]: enabled }));
    });
  }, []);

  useEffect(() => {
    let alive = true;
    let handle: { remove: () => Promise<void> } | null = null;
    void addUpdateProgressListener((event) => {
      if (!alive) return;
      setUpdateProgress(event);
    }).then((listener) => {
      if (!listener) return;
      if (alive) handle = listener;
      else void listener.remove();
    });
    return () => {
      alive = false;
      if (handle) void handle.remove();
    };
  }, []);
  const providers = modelsInfo?.providers ?? [];
  const configured = modelsInfo?.configured ?? false;
  const defaultTemperature = modelsInfo?.defaults.temperature ?? 0.7;
  const temperature = settings.temperature ?? defaultTemperature;
  const maxPromptChars = modelsInfo?.limits.maxSystemPromptChars ?? CLIENT_CONFIG.maxSystemPromptChars;
  const selected = findSelectedModel(providers, settings.providerId, settings.model);
  const contextWindowTokens = normalizeContextWindow(settings.contextWindowTokens);
  const chatIdleTimeoutSec = settings.chatIdleTimeoutSec ?? CLIENT_CONFIG.chatIdleTimeoutMs / 1000;
  const imageTimeoutSec = settings.imageTimeoutSec ?? CLIENT_CONFIG.imageTimeoutMs / 1000;
  const showDesktopToggle = !isDesktop || settings.desktopMode;
  const archivedConversations = conversations.filter((conversation) => conversation.archived);
  const sortedLibrary = useMemo(() => {
    const list = [...mediaLibrary];
    list.sort((a, b) =>
      settings.mediaLibraryOrder === "oldest" ? a.createdAt - b.createdAt : b.createdAt - a.createdAt,
    );
    return list;
  }, [mediaLibrary, settings.mediaLibraryOrder]);
  const visibleLibrary = useMemo(
    () => sortedLibrary.filter((item) => mediaFilter === "all" || item.kind === mediaFilter),
    [sortedLibrary, mediaFilter],
  );

  async function handleExportDiagnostics() {
    setExportingDiagnostics(true);
    setDiagnosticsMessage("");
    try {
      const result = await exportDiagnosticReport();
      setDiagnosticsMessage(
        result.count > 0
          ? `已导出 ${result.count} 条日志到下载目录：${result.displayName}`
          : `当前没有错误记录，已导出空报告：${result.displayName}`,
      );
    } catch (error) {
      logDiagnosticError("diagnostics", error);
      setDiagnosticsMessage(
        `导出失败：${error instanceof Error ? error.message : "无法保存诊断日志。"}`,
      );
    } finally {
      setExportingDiagnostics(false);
    }
  }

  async function handleCheckUpdate() {
    setChecking(true);
    setCheckMessage("");
    setUpdateNotice("");
    setUpdateError("");
    setUpdateProgress(null);
    updateFilePathRef.current = "";
    setUpdateFilePath("");
    const result = await checkForUpdate(settings.updateSource, settings.updateChannel ?? "stable");
    setChecking(false);
    if (result.error) {
      setCheckMessage(result.error);
      logAudit("update", "检查更新", "error", result.error);
      return;
    }
    if (result.info) {
      saveUpdateInfo(result.info);
      onUpdateInfo(result.info);
      logAudit(
        "update",
        "检查更新",
        "info",
        `v${result.info.version}${result.info.sha256 ? "（含 SHA-256）" : ""}`,
      );
      setCheckMessage(
        isNewerVersion(result.info.version, APP_VERSION)
          ? `发现新版本 v${result.info.version}`
          : `当前已是最新版本（更新源最新为 v${result.info.version}）。`,
      );
    }
  }

  function formatUpdateProgress(progress: UpdateProgress): string {
    if (progress.phase === "verifying") return "正在校验安装包（SHA-256）…";
    if (progress.phase === "done") return "安装包已下载并通过校验。";
    if (progress.phase === "cancelled") return "已取消下载。";
    if (progress.phase === "error") return progress.error || "下载更新失败。";
    if (progress.phase === "downloading") {
      const received = progress.received ?? 0;
      const total = progress.total ?? 0;
      const percent = progress.percent ?? (total > 0 ? (received / total) * 100 : 0);
      return total > 0
        ? `正在下载 ${formatByteSize(received)} / ${formatByteSize(total)}（${Math.round(percent)}%）`
        : `正在下载 ${formatByteSize(received)}…`;
    }
    return "准备下载…";
  }

  async function handleDownloadUpdate() {
    if (!updateInfo) return;
    if (!updateInfo.sha256) {
      setUpdateError("更新源未提供 SHA-256 校验值，已禁用应用内直接安装。请使用下方下载链接手动下载。");
      return;
    }
    setUpdateDownloading(true);
    setUpdateError("");
    setUpdateNotice("");
    setUpdateProgress({ phase: "starting" });
    logAudit("update", "开始下载更新", "info", `v${updateInfo.version}`);
    try {
      const result = await downloadUpdate({
        url: updateInfo.url,
        fileName: updateInfo.fileName || `Lume-v${updateInfo.version}.apk`,
        sha256: updateInfo.sha256,
        expectedBytes: updateInfo.size,
      });
      updateFilePathRef.current = result.filePath;
      setUpdateFilePath(result.filePath);
      setUpdateProgress({
        phase: "done",
        received: result.bytes,
        total: result.bytes,
        percent: 100,
      });
      setUpdateNotice(
        result.verified
          ? `下载完成并通过 SHA-256 校验。文件保存在应用缓存：${result.fileName}`
          : "下载完成，但更新源未提供校验值。",
      );
      logAudit("update", "下载更新", "allowed", `v${updateInfo.version}，${result.bytes} 字节，校验=${result.verified}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "下载更新失败。";
      if (message.includes("取消")) {
        setUpdateNotice("已取消下载。");
        setUpdateProgress({ phase: "cancelled" });
        logAudit("update", "取消下载更新", "info", `v${updateInfo.version}`);
      } else {
        setUpdateError(message);
        setUpdateProgress({ phase: "error", error: message });
        logAudit("update", "下载更新", "error", message);
      }
    } finally {
      setUpdateDownloading(false);
    }
  }

  async function handleCancelUpdate() {
    try {
      await cancelUpdateDownload();
    } catch {
      /* ignore */
    }
  }

  async function handleInstallUpdate() {
    const filePath = updateFilePathRef.current || updateFilePath;
    if (!filePath) return;
    setInstallingUpdate(true);
    setUpdateError("");
    logAudit("update", "请求安装更新", "info", updateInfo ? `v${updateInfo.version}` : "");
    try {
      const result = await installUpdate(filePath);
      if (result.needsPermission) {
        setUpdateNotice("请在系统设置中允许 Lume 安装未知应用，然后返回这里再次点击「安装更新」。");
        logAudit("update", "请求安装权限", "info");
      } else {
        setUpdateNotice("已打开系统安装界面，请按提示确认安装。");
        logAudit("update", "启动更新安装", "allowed");
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "无法启动更新安装。";
      setUpdateError(message);
      logAudit("update", "请求安装更新", "error", message);
    } finally {
      setInstallingUpdate(false);
    }
  }

  function refreshAudit() {
    setAuditEntries(loadAuditLog());
  }

  async function handleExportAudit() {
    setAuditBusy(true);
    setAuditNotice("");
    try {
      logAudit("privacy", "导出审计日志", "allowed");
      const result = await exportAuditLog();
      setAuditNotice(`已导出 ${result.entries} 条审计记录：${result.fileName}`);
      refreshAudit();
    } catch (error) {
      const message = error instanceof Error ? error.message : "导出审计日志失败。";
      setAuditNotice(message);
      logAudit("privacy", "导出审计日志", "error", message);
      refreshAudit();
    } finally {
      setAuditBusy(false);
    }
  }

  function handleClearAudit() {
    if (!window.confirm("确定清空本机权限与隐私审计记录吗？此操作不会影响会话或文件。")) return;
    clearAuditLog();
    logAudit("privacy", "清空审计日志", "allowed");
    refreshAudit();
    setAuditNotice("已清空审计记录。");
  }

  async function handleRevokeAll() {
    if (!onRevokeAllAuthorizations) return;
    if (!window.confirm("确定撤销全部目录授权并重置文件读写策略吗？模型将无法再访问这些目录，直到你重新授权。")) return;
    setAuditBusy(true);
    setAuditNotice("");
    try {
      await onRevokeAllAuthorizations();
      refreshAudit();
      setAuditNotice("已撤销全部目录授权，文件读写策略已重置为「每次询问」。");
      setDirectoryNotice("已撤销全部目录授权。");
    } catch (error) {
      const message = error instanceof Error ? error.message : "撤销授权失败。";
      setAuditNotice(message);
    } finally {
      setAuditBusy(false);
    }
  }

  async function handleDownloadMedia(item: MediaLibraryItem) {
    setMediaNotice("");
    try {
      const message = await saveMediaToDownloads(item.file);
      setMediaNotice(message);
    } catch (error) {
      setMediaNotice(error instanceof Error ? error.message : "下载媒体文件失败。");
    }
  }

  async function handleShareMedia(item: MediaLibraryItem) {
    setMediaNotice("");
    try {
      await shareMediaFile(item.file);
    } catch (error) {
      setMediaNotice(error instanceof Error ? error.message : "分享媒体文件失败。");
    }
  }

  async function handlePickDirectory() {
    setDirectoryBusy(true);
    setDirectoryNotice("");
    try {
      await onPickDirectory();
      setDirectoryNotice("已添加授权目录。模型只能访问这里列出的目录。");
    } catch (error) {
      setDirectoryNotice(error instanceof Error ? error.message : "选择目录失败。");
    } finally {
      setDirectoryBusy(false);
    }
  }

  async function handleVerifyDirectories() {
    setDirectoryBusy(true);
    setDirectoryNotice("");
    try {
      await onVerifyDirectories();
      setDirectoryNotice("已校验授权，失效的目录已移除。");
    } catch (error) {
      setDirectoryNotice(error instanceof Error ? error.message : "校验授权失败。");
    } finally {
      setDirectoryBusy(false);
    }
  }

  function prefersReducedMotion(): boolean {
    return (
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
  }

  function setIndicatorTarget(index: number, animate: boolean) {
    const indicator = indicatorRef.current;
    const rect = getTabRect(index);
    if (!indicator || !rect) return;
    if (!animate) indicator.style.transition = "none";
    else indicator.style.removeProperty("transition");
    indicator.style.width = `${rect.width}px`;
    indicator.style.transform = `translateX(${rect.left}px)`;
    if (!animate) {
      requestAnimationFrame(() => {
        indicator.style.removeProperty("transition");
      });
    }
  }

  function transitionToGroup(targetIndex: number, direction: "next" | "previous") {
    const target = GROUPS[targetIndex];
    if (!target) return;
    const content = contentRef.current;
    const width = content?.offsetWidth || window.innerWidth;
    const duration = prefersReducedMotion() ? 0 : 190;
    clearSettleTimer();
    clearContentInline();
    dragModeRef.current = null;
    tabDragRef.current = null;
    if (content && duration > 0) {
      content.style.willChange = "transform, opacity";
      content.style.transition = `transform ${duration}ms cubic-bezier(0.22,1,0.36,1), opacity ${duration}ms`;
      content.style.transform = `translateX(${direction === "next" ? -width : width}px)`;
      content.style.opacity = "0.35";
    }
    moveIndicator(targetIndex, true);
    centerTab(targetIndex, true);
    const activate = () => {
      clearSettleTimer();
      clearContentInline();
      selectGroup(target.id);
    };
    if (duration === 0) {
      activate();
      return;
    }
    settleTimerRef.current = window.setTimeout(activate, duration);
  }

  function snapTabsBack(drag = tabDragRef.current) {
    const content = contentRef.current;
    const indicator = indicatorRef.current;
    const duration = prefersReducedMotion() ? 0 : 240;
    const scroll = tabScrollRef.current;
    if (scroll && drag) {
      if (duration > 0) {
        scroll.scrollTo({ left: drag.startScroll, behavior: "smooth" });
      } else {
        scroll.scrollLeft = drag.startScroll;
      }
    }
    if (content && duration > 0) {
      content.style.transition = `transform ${duration}ms cubic-bezier(0.22,1,0.36,1), opacity ${duration}ms`;
      content.style.transform = "translateX(0px)";
      content.style.opacity = "1";
    }
    setIndicatorTarget(groupIndex, true);
    clearTabColors();
    dragModeRef.current = null;
    tabDragRef.current = null;
    if (duration === 0) {
      clearContentInline();
      return;
    }
    clearSettleTimer();
    settleTimerRef.current = window.setTimeout(() => {
      clearContentInline();
      if (indicator) indicator.style.removeProperty("will-change");
      settleTimerRef.current = null;
    }, duration + 30);
  }

  function handleTabSwipeStart(info: SwipeInfo) {
    clearSettleTimer();
    clearContentInline();
    dragModeRef.current = null;
    tabDragRef.current = null;
    if (info.direction === "right" && groupIndex === 0) {
      const page = pageSwipeRef.current;
      if (page) {
        dragModeRef.current = "page";
        page.start(info);
      }
      return;
    }
    const targetIndex =
      info.direction === "left" ? groupIndex + 1 : groupIndex - 1;
    if (targetIndex < 0 || targetIndex >= GROUPS.length) return;
    const from = getTabRect(groupIndex);
    const to = getTabRect(targetIndex);
    if (!from || !to) return;
    dragModeRef.current = "tabs";
    tabDragRef.current = {
      from,
      to,
      dir: targetIndex > groupIndex ? 1 : -1,
      width: contentRef.current?.offsetWidth || window.innerWidth,
      startScroll: tabScrollRef.current?.scrollLeft ?? 0,
      targetScroll:
        centeredScrollLeft(targetIndex) ?? tabScrollRef.current?.scrollLeft ?? 0,
    };
    const content = contentRef.current;
    const indicator = indicatorRef.current;
    if (content) {
      content.style.transition = "none";
      content.style.animation = "none";
      content.style.willChange = "transform, opacity";
      content.style.transform = "translateX(0px)";
      content.style.opacity = "1";
    }
    if (indicator) {
      indicator.style.transition = "none";
      indicator.style.willChange = "transform, width";
    }
  }

  function handleTabSwipeMove(info: SwipeInfo) {
    if (dragModeRef.current === "page") {
      pageSwipeRef.current?.move(info);
      return;
    }
    const drag = tabDragRef.current;
    if (dragModeRef.current !== "tabs" || !drag) return;
    let dx = info.deltaX;
    if (drag.dir === 1) dx = Math.min(0, Math.max(dx, -drag.width));
    else dx = Math.max(0, Math.min(dx, drag.width));
    const content = contentRef.current;
    if (content) content.style.transform = `translateX(${dx}px)`;
    const frac = Math.min(1, Math.abs(dx) / drag.width);
    const indicator = indicatorRef.current;
    if (indicator) {
      indicator.style.width = `${drag.from.width + (drag.to.width - drag.from.width) * frac}px`;
      indicator.style.transform = `translateX(${drag.from.left + (drag.to.left - drag.from.left) * frac}px)`;
    }
    const scroll = tabScrollRef.current;
    if (scroll) {
      scroll.scrollLeft = drag.startScroll + (drag.targetScroll - drag.startScroll) * frac;
    }
    const fromButton = tabRefs.current[GROUPS[groupIndex].id];
    const toButton = tabRefs.current[GROUPS[groupIndex + drag.dir].id];
    const switched = frac >= 0.5;
    if (fromButton) {
      fromButton.style.color = switched ? "rgb(var(--muted))" : "#fff";
    }
    if (toButton) {
      toButton.style.color = switched ? "#fff" : "rgb(var(--muted))";
    }
  }

  function handleTabSwipeEnd(info: SwipeEndInfo) {
    if (dragModeRef.current === "page") {
      dragModeRef.current = null;
      pageSwipeRef.current?.end(info);
      return;
    }
    const drag = tabDragRef.current;
    dragModeRef.current = null;
    tabDragRef.current = null;
    if (!drag) return;
    const targetIndex = groupIndex + drag.dir;
    const expected = drag.dir === 1 ? "left" : "right";
    if (
      info.committed &&
      info.direction === expected &&
      targetIndex >= 0 &&
      targetIndex < GROUPS.length
    ) {
      transitionToGroup(targetIndex, drag.dir === 1 ? "next" : "previous");
    } else {
      snapTabsBack(drag);
    }
  }

  function handleTabSwipeCancel() {
    if (dragModeRef.current === "page") {
      dragModeRef.current = null;
      pageSwipeRef.current?.cancel();
      return;
    }
    if (dragModeRef.current === "tabs") snapTabsBack();
  }

  useHorizontalSwipe({
    enabled: true,
    targetRef: bodyRef,
    ignoreSelector: "[data-settings-tabs]",
    insets: gestureInsets,
    threshold: 48,
    onSwipeStart: handleTabSwipeStart,
    onSwipeMove: handleTabSwipeMove,
    onSwipeEnd: handleTabSwipeEnd,
    onSwipeCancel: handleTabSwipeCancel,
  });

  useHorizontalSwipe({
    enabled: true,
    targetRef: tabScrollRef,
    insets: gestureInsets,
    threshold: 48,
    onSwipeStart: handleTabSwipeStart,
    onSwipeMove: handleTabSwipeMove,
    onSwipeEnd: handleTabSwipeEnd,
    onSwipeCancel: handleTabSwipeCancel,
  });

  return (
    <FullScreenPage
      title="设置"
      onClose={onClose}
      zIndex={zIndex}
      pageSwipeRef={pageSwipeRef}
      bodyRef={bodyRef}
      swipeBack
    >
      <div className="sticky top-0 z-10 border-b border-line/70 bg-canvas/95 backdrop-blur">
        <div
          ref={tabScrollRef}
          role="tablist"
          aria-label="设置分类"
          data-swipe-allow="true"
          data-settings-tabs="true"
          className="relative flex overflow-x-auto px-3 py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          <div
            ref={tabTrackRef}
            className="relative mx-auto flex w-max min-w-full items-center gap-1"
          >
            <div
              ref={indicatorRef}
              aria-hidden="true"
              className="pointer-events-none absolute left-0 top-0 z-0 h-9 rounded-xl bg-accent shadow-sm transition-[transform,width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
              style={{ width: 0, opacity: 0 }}
            />
            {GROUPS.map((item) => {
              const Icon = item.icon;
              const active = item.id === group;
              return (
                <button
                  key={item.id}
                  ref={(node) => {
                    tabRefs.current[item.id] = node;
                  }}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => selectGroup(item.id)}
                  className={clsx(
                    "relative z-10 inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl px-3 text-xs font-medium transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                    active ? "text-white" : "text-muted hover:text-ink",
                  )}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  {item.label}
                  {item.id === "about" && updateAvailable ? (
                    <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-danger" aria-label="有新版本" />
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div
        ref={contentRef}
        className="w-full touch-pan-y"
      >
        <div
          key={group}
          className={clsx(
            "mx-auto w-full max-w-2xl space-y-6 px-4 py-5",
            tabMotion === "next" && "lume-tab-enter-from-right",
            tabMotion === "previous" && "lume-tab-enter-from-left",
          )}
        >
        {group === "appearance" ? (
          <>
            <Section title="主题">
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { value: "light", label: "浅色" },
                    { value: "dark", label: "深色" },
                    { value: "system", label: "跟随系统" },
                  ] as const
                ).map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={settings.theme === option.value}
                    onClick={() => onChange({ theme: option.value })}
                    className={clsx(
                      "h-10 rounded-xl border text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                      settings.theme === option.value
                        ? "border-accent bg-accent-soft text-accent"
                        : "border-line bg-surface text-muted hover:text-ink",
                    )}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </Section>
            <LaunchAnimationSetting />
            <Section title="界面模式">
              {showDesktopToggle ? (
                <div className="rounded-2xl border border-line bg-surface px-3.5 py-3">
                  <button
                    type="button"
                    disabled={viewportLocked}
                    onClick={() => onChange({ desktopMode: !settings.desktopMode })}
                    aria-pressed={settings.desktopMode}
                    className="w-full rounded-xl bg-accent px-3 py-2.5 text-xs font-medium text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {settings.desktopMode ? "退出电脑版，回到手机界面" : "切换到电脑界面"}
                  </button>
                  <p className="mt-2 text-[11px] leading-5 text-faint">
                    {viewportLocked
                      ? "正在生成回复，结束后可切换界面模式。"
                      : "切换后会重新载入页面以应用桌面宽度布局。"}
                  </p>
                </div>
              ) : (
                <p className="text-xs leading-5 text-muted">当前屏幕已使用宽屏布局。</p>
              )}
            </Section>
            <Section title="字号缩放">
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { value: 1, label: "标准" },
                    { value: 1.15, label: "大" },
                    { value: 1.3, label: "特大" },
                  ] as const
                ).map((option) => {
                  const active = Math.abs((settings.fontScale ?? 1) - option.value) < 0.01;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        onChange({ fontScale: option.value });
                        logAudit("settings", "调整界面字号", "info", option.label);
                      }}
                      className={clsx(
                        "h-10 rounded-xl border text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                        active
                          ? "border-accent bg-accent-soft text-accent"
                          : "border-line bg-surface text-muted hover:text-ink",
                      )}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
              <p className="mt-2 text-[11px] leading-5 text-faint">
                调整应用界面文字大小，立即生效，不会改变会话与导出内容。
              </p>
            </Section>
            <Section title="隐私模式">
              <div className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-surface px-3.5 py-3">
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 text-[13px] font-medium text-ink">
                    <EyeOff className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                    隐藏会话标题
                  </p>
                  <p className="mt-1 text-[11px] leading-5 text-muted">
                开启后，侧栏与顶部栏中的会话标题只显示占位文字，适合在公共场合浏览；输入与模型调用不受影响。
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={Boolean(settings.privacyMode)}
                  onClick={() => {
                    const next = !settings.privacyMode;
                    onChange({ privacyMode: next });
                    logAudit("privacy", next ? "开启隐私模式" : "关闭隐私模式", "info");
                  }}
                  className={clsx(
                    "relative h-6 w-11 shrink-0 rounded-full transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                    settings.privacyMode ? "bg-accent" : "bg-line",
                  )}
                  aria-label="切换隐私模式"
                >
                  <span
                    className={clsx(
                      "absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition",
                      settings.privacyMode ? "left-[22px]" : "left-0.5",
                    )}
                  />
                </button>
              </div>
            </Section>
          </>
        ) : null}

        {group === "models" ? (
          <>
            {!configured && !loadingModels ? (
              <div className="rounded-2xl border border-amber-500/25 bg-amber-500/[0.07] px-3.5 py-3 text-xs leading-5 text-amber-700 dark:text-amber-300">
                还没有添加服务商。在下方「服务商」中填写接口地址、API Key 和模型即可开始使用。
              </div>
            ) : null}
            <Section title="默认模型">
              <ModelSelect
                id="settings-model"
                providers={providers}
                providerId={settings.providerId}
                model={settings.model}
                onChange={(providerId, model) => onChange({ providerId, model })}
                disabled={loadingModels}
                placeholder={loadingModels ? "正在读取模型…" : "尚未添加服务商"}
                ariaLabel="选择默认模型"
                className="h-10 w-full appearance-none rounded-xl border border-line bg-surface px-3 text-sm text-ink outline-none transition focus:border-accent focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-60"
              />
              {selected ? (
                <p className="mt-2 text-[11px] leading-5 text-muted">
                  当前：{selected.providerName} / {selected.modelLabel}
                </p>
              ) : null}
              <div className="mt-3 rounded-2xl border border-line bg-surface px-3.5 py-2.5">
                <p className="mb-2 text-[11px] leading-5 text-muted">
                  默认推理深度也可在对话输入栏调整。
                </p>
                <ReasoningControls
                  model={selected}
                  effort={settings.reasoningEffort ?? "auto"}
                  onEffortChange={(effort) => onChange({ reasoningEffort: effort })}
                  disabled={loadingModels}
                />
              </div>
            </Section>
            <Section title="生图 / 生视频">
              <div className="space-y-2.5">
                <div className="rounded-2xl border border-line bg-surface px-3.5 py-3">
                  <p className="flex items-center gap-1.5 text-[13px] font-medium text-ink">
                    <Sparkles className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                    用对话模型优化提示词
                  </p>
                  <p className="mt-1 text-[11px] leading-5 text-muted">
                    生图页与设置里的「生图」开关实时同步；生视频页与设置里的「生视频」开关实时同步，两者互不影响。开启后先由对话模型优化提示词并等待你确认，确认前不会调用生图/生视频模型。
                  </p>
                </div>
                {(["image", "video"] as const).map((mode) => {
                  const label = mode === "image" ? "生图" : "生视频";
                  const enabled = mediaPromptAssist[mode];
                  return (
                    <div
                      key={mode}
                      className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-surface px-3.5 py-3"
                    >
                      <div className="min-w-0">
                        <p className="text-[13px] font-medium text-ink">{label}提示词优化</p>
                        <p className="mt-1 text-[11px] leading-5 text-muted">
                          与{label}页面的勾选框实时同步；开启后先由对话模型优化提示词并等待确认。
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={enabled}
                        onClick={() => {
                          const next = !enabled;
                          setMediaPromptAssist((previous) => ({ ...previous, [mode]: next }));
                          saveMediaPromptAssist(mode, next);
                          logAudit("settings", next ? `开启${label}提示词优化` : `关闭${label}提示词优化`, "info");
                        }}
                        className={clsx(
                          "relative h-6 w-11 shrink-0 rounded-full transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                          enabled ? "bg-accent" : "bg-line",
                        )}
                        aria-label={`${label}：用对话模型优化提示词`}
                      >
                        <span
                          className={clsx(
                            "absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition",
                            enabled ? "left-[22px]" : "left-0.5",
                          )}
                        />
                      </button>
                    </div>
                  );
                })}
              </div>
            </Section>
            <Section title="生成参数">
              <div className="rounded-2xl border border-line bg-surface px-3.5 py-3">
                <div className="flex items-center justify-between gap-3">
                  <label htmlFor="settings-temperature" className="text-sm font-medium text-ink">
                    温度
                  </label>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onChange({ temperature: undefined })}
                      className="rounded-lg px-2 py-1 text-[11px] text-muted transition hover:bg-black/5 hover:text-ink dark:hover:bg-white/10"
                    >
                      用默认值
                    </button>
                    <span className="w-9 text-right font-mono text-xs text-muted">
                      {temperature.toFixed(1)}
                    </span>
                  </div>
                </div>
                <input
                  id="settings-temperature"
                  type="range"
                  min={0}
                  max={2}
                  step={0.1}
                  value={temperature}
                  onChange={(event) => onChange({ temperature: Number(event.target.value) })}
                  className="mt-2 h-2 w-full cursor-pointer accent-[rgb(var(--accent))]"
                />
                <p className="mt-2 text-[11px] leading-5 text-muted">
                  单次回复长度由所选模型决定；达到输出上限时会自动续写剩余内容。
                </p>
              </div>
            </Section>
            <Section title="上下文与可靠性">
              <div className="space-y-3 rounded-2xl border border-line bg-surface px-3.5 py-3">
                <label className="flex items-center justify-between gap-3 text-xs text-ink">
                  <span>
                    上下文窗口（tokens）
                    <span className="mt-0.5 block text-[11px] text-faint">
                      模型实际窗口更大时可调高；仅影响本地历史裁剪
                    </span>
                  </span>
                  <Select
                    ariaLabel="上下文窗口"
                    value={String(contextWindowTokens)}
                    onChange={(value) => onChange({ contextWindowTokens: Number(value) })}
                    options={CONTEXT_WINDOW_OPTIONS.map((value) => ({
                      value: String(value),
                      label: value.toLocaleString(),
                    }))}
                    className="h-9 w-32"
                  />
                </label>
                <label className="flex items-center justify-between gap-3 text-xs text-ink">
                  <span>
                    自动压缩
                    <span className="mt-0.5 block text-[11px] text-faint">
                      接近上限时先摘要较早的消息再发送
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    checked={settings.autoCompact !== false}
                    onChange={(event) => onChange({ autoCompact: event.target.checked })}
                    className="h-5 w-5 accent-[rgb(var(--accent))]"
                    aria-label="自动压缩"
                  />
                </label>
                <label className="flex items-center justify-between gap-3 text-xs text-ink">
                  <span>
                    失败自动重试
                    <span className="mt-0.5 block text-[11px] text-faint">
                      仅在没有收到任何内容时重试
                    </span>
                  </span>
                  <Select
                    ariaLabel="失败自动重试次数"
                    value={String(Math.min(3, Math.max(0, settings.chatRetries ?? 1)))}
                    onChange={(value) => onChange({ chatRetries: Number(value) })}
                    options={[0, 1, 2, 3].map((value) => ({
                      value: String(value),
                      label: value === 0 ? "关闭" : `${value} 次`,
                    }))}
                    className="h-9 w-24"
                  />
                </label>
                <div className="flex items-center justify-between gap-3 text-xs text-ink">
                  <span>
                    备用模型
                    <span className="mt-0.5 block text-[11px] text-faint">
                      主模型请求失败且未产生回复时尝试一次
                    </span>
                  </span>
                  <ModelSelect
                    id="settings-fallback-model"
                    providers={providers}
                    providerId={settings.fallbackProviderId ?? ""}
                    model={settings.fallbackModel ?? ""}
                    onChange={(providerId, model) =>
                      onChange(
                        providerId && model
                          ? { fallbackProviderId: providerId, fallbackModel: model }
                          : { fallbackProviderId: undefined, fallbackModel: undefined },
                      )
                    }
                    ariaLabel="备用模型"
                    placeholder="不使用"
                    className="w-44"
                  />
                </div>
              </div>
            </Section>
            <Section title="超时设置">
              <div className="space-y-3 rounded-2xl border border-line bg-surface px-3.5 py-3">
                <label className="flex items-center justify-between gap-3 text-xs text-ink">
                  <span>
                    对话无响应超时（秒）
                    <span className="mt-0.5 block text-[11px] text-faint">15–600</span>
                  </span>
                  <input
                    type="number"
                    min={15}
                    max={600}
                    value={chatIdleTimeoutSec}
                    onChange={(event) => {
                      const value = Number(event.target.value);
                      if (!Number.isFinite(value)) return;
                      onChange({ chatIdleTimeoutSec: Math.min(600, Math.max(15, Math.round(value))) });
                    }}
                    className="h-9 w-24 rounded-xl border border-line bg-canvas px-2 text-right text-sm text-ink outline-none focus:border-accent"
                  />
                </label>
                <label className="flex items-center justify-between gap-3 text-xs text-ink">
                  <span>
                    图片生成超时（秒）
                    <span className="mt-0.5 block text-[11px] text-faint">30–1800</span>
                  </span>
                  <input
                    type="number"
                    min={30}
                    max={1800}
                    value={imageTimeoutSec}
                    onChange={(event) => {
                      const value = Number(event.target.value);
                      if (!Number.isFinite(value)) return;
                      onChange({ imageTimeoutSec: Math.min(1800, Math.max(30, Math.round(value))) });
                    }}
                    className="h-9 w-24 rounded-xl border border-line bg-canvas px-2 text-right text-sm text-ink outline-none focus:border-accent"
                  />
                </label>
              </div>
            </Section>
            <Section title="服务商">
              <ProviderManager onProvidersChanged={onProvidersChanged} />
            </Section>
          </>
        ) : null}

        {group === "presets" ? (
          <>
            <div className="rounded-2xl border border-line/70 bg-surface/70 px-4 py-3 text-xs leading-5 text-muted">
              系统提示词按层叠加：固定的内置安全与格式说明 → Lume 全局预设 → 回复风格 → 当前技能提示词。总长度上限 {maxPromptChars} 字符。
            </div>
            <Section title="Lume 全局预设">
              <label htmlFor="settings-system-prompt" className="sr-only">
                系统提示词
              </label>
              <textarea
                id="settings-system-prompt"
                value={settings.systemPrompt}
                onChange={(event) => onChange({ systemPrompt: event.target.value })}
                maxLength={maxPromptChars}
                rows={6}
                placeholder="留空则使用内置默认提示词。"
                className="w-full resize-y rounded-2xl border border-line bg-surface px-3.5 py-3 text-sm leading-6 text-ink outline-none placeholder:text-faint focus:border-accent focus-visible:ring-2 focus-visible:ring-accent"
              />
              <p className="mt-2 text-[11px] leading-5 text-faint">
                例如设定你的身份、语气偏好或通用工作方式。当前 {settings.systemPrompt.length}/{maxPromptChars} 字符。
              </p>
            </Section>
            <Section title="回复风格">
              <div className="grid gap-2 sm:grid-cols-2">
                {REPLY_STYLE_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={(settings.replyStyle ?? "default") === option.value}
                    onClick={() => onChange({ replyStyle: option.value })}
                    className={clsx(
                      "rounded-xl border px-3.5 py-3 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                      (settings.replyStyle ?? "default") === option.value
                        ? "border-accent bg-accent-soft text-ink"
                        : "border-line bg-surface text-ink hover:border-accent/40",
                    )}
                  >
                    <span className="block text-sm font-medium">{option.label}</span>
                    <span className="mt-1 block text-[11px] leading-5 text-muted">
                      {option.description}
                    </span>
                  </button>
                ))}
              </div>
            </Section>
            <Section title="技能">
              <div className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-surface px-3.5 py-3">
                <div className="text-xs leading-5 text-muted">
                  已配置 <span className="font-medium text-ink">{skillsCount}</span> 个技能。
                  技能会在消息以 /技能名 开头或包含关键词时自动附加提示词。
                </div>
                <button
                  type="button"
                  onClick={onOpenSkills}
                  className="shrink-0 rounded-xl bg-accent px-3 py-2 text-xs font-medium text-white transition hover:brightness-110"
                >
                  管理技能
                </button>
              </div>
            </Section>
          </>
        ) : null}

        {group === "archive" ? (
          <>
            <Section title="已归档对话">
              {archivedConversations.length === 0 ? (
                <p className="text-xs leading-5 text-muted">还没有归档的对话。</p>
              ) : (
                <ul className="space-y-1.5">
                  {archivedConversations.map((conversation) => (
                    <li
                      key={conversation.id}
                      className="flex items-center gap-2 rounded-xl border border-line bg-surface px-3 py-2.5"
                    >
                      <span className="min-w-0 flex-1 truncate text-sm text-ink">
                        {conversation.title}
                      </span>
                      <span className="shrink-0 rounded-full bg-black/[0.05] px-2 py-0.5 text-[10px] text-muted dark:bg-white/[0.08]">
                        {conversation.kind === "image" ? "生图" : conversation.kind === "video" ? "生视频" : "对话"}
                      </span>
                      <button
                        type="button"
                        onClick={() => onRestoreConversation(conversation.id)}
                        className="shrink-0 rounded-lg border border-line px-2.5 py-1.5 text-[11px] font-medium text-ink transition hover:bg-black/[0.04] dark:hover:bg-white/[0.06]"
                      >
                        恢复
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteConversation(conversation.id)}
                        aria-label={`删除归档对话：${conversation.title}`}
                        className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-danger/10 hover:text-danger"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Section>
            <Section title="全局媒体库">
              <div className="rounded-2xl border border-line bg-surface px-3.5 py-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs leading-5 text-muted">
                    图片与视频保存在独立媒体库中，删除对话不会删除这里的媒体。共 {mediaLibrary.length} 项
                    {mediaFilter !== "all"
                      ? `（${mediaFilter === "image" ? "图片" : "视频"} ${visibleLibrary.length} 项）`
                      : ""}
                    。
                  </div>
                  <div className="flex items-center gap-2">
                    <Select
                      ariaLabel="媒体库排序"
                      value={settings.mediaLibraryOrder ?? "newest"}
                      onChange={(value) =>
                        onChange({
                          mediaLibraryOrder: value === "oldest" ? "oldest" : "newest",
                        })
                      }
                      options={[
                        { value: "newest", label: "最新优先" },
                        { value: "oldest", label: "最早优先" },
                      ]}
                      title="媒体库排序"
                      className="h-8 w-auto px-2 text-[11px]"
                    />
                    {mediaLibrary.length > 0 ? (
                      <button
                        type="button"
                        onClick={() => ask({
                          title: "清空媒体库",
                          description: "清空全局媒体库？对话里的媒体文件会保留。",
                          onConfirm: onClearMediaLibrary,
                        })}
                        className="h-8 shrink-0 whitespace-nowrap rounded-lg border border-line px-2.5 text-[11px] font-medium text-danger transition hover:bg-danger/10"
                      >
                        清空媒体库
                      </button>
                    ) : null}
                  </div>
                </div>
                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      ["all", `全部 ${mediaLibrary.length}`],
                      [
                        "image",
                        `图片 ${mediaLibrary.filter((item) => item.kind === "image").length}`,
                      ],
                      [
                        "video",
                        `视频 ${mediaLibrary.filter((item) => item.kind === "video").length}`,
                      ],
                    ] as const
                  ).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setMediaFilter(value)}
                      className={`h-7 rounded-lg border px-2.5 text-[11px] font-medium transition ${
                        mediaFilter === value
                          ? "border-accent/50 bg-accent/10 text-accent"
                          : "border-line text-muted hover:bg-black/[0.04] dark:hover:bg-white/[0.06]"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {mediaNotice ? (
                  <p role="status" className="mt-2 text-[11px] leading-5 text-muted">
                    {mediaNotice}
                  </p>
                ) : null}
                {visibleLibrary.length === 0 ? (
                  <p className="mt-3 text-xs leading-5 text-faint">
                    {mediaLibrary.length === 0
                      ? "还没有保存的图片或视频。"
                      : "该分类下还没有保存的媒体。"}
                  </p>
                ) : (
                  <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                    {visibleLibrary.map((item) => (
                      <div
                        key={item.id}
                        className="overflow-hidden rounded-xl border border-line bg-canvas"
                      >
                        <button
                          type="button"
                          onClick={() => setPreviewMedia(item)}
                          aria-label={`全屏预览：${item.prompt || mediaFileDisplayName(item.file)}`}
                          title="点击全屏预览"
                          className="group relative block aspect-square w-full bg-black/5 text-left dark:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
                        >
                          {item.kind === "video" ? (
                            <video
                              src={item.file.url}
                              playsInline
                              preload="metadata"
                              muted
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={item.file.url}
                              alt={item.prompt ?? "Lume 生成的图片"}
                              className="h-full w-full object-cover"
                              loading="lazy"
                            />
                          )}
                          <span className="pointer-events-none absolute inset-0 grid place-items-center bg-black/0 transition group-hover:bg-black/20">
                            <span className="grid h-9 w-9 place-items-center rounded-full bg-black/55 text-white shadow-lg">
                              {item.kind === "video" ? (
                                <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                              ) : (
                                <Maximize2 className="h-4 w-4" aria-hidden="true" />
                              )}
                            </span>
                          </span>
                        </button>
                        <div className="space-y-1.5 p-2">
                          <p className="line-clamp-2 text-[11px] leading-4 text-muted" title={item.prompt}>
                            {item.prompt || mediaFileDisplayName(item.file)}
                          </p>
                          <div className="flex items-center justify-between gap-1">
                            <div className="flex items-center gap-0.5">
                              <button
                                type="button"
                                onClick={() => void handleDownloadMedia(item)}
                                aria-label="下载媒体文件"
                                title="下载"
                                className="grid h-7 w-7 place-items-center rounded-lg text-muted transition hover:bg-black/5 hover:text-ink dark:hover:bg-white/10"
                              >
                                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleShareMedia(item)}
                                aria-label="分享媒体文件"
                                title="分享"
                                className="grid h-7 w-7 place-items-center rounded-lg text-muted transition hover:bg-black/5 hover:text-ink dark:hover:bg-white/10"
                              >
                                <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            </div>
                            <button
                              type="button"
                              onClick={() => ask({
                                title: "从媒体库删除",
                                description: "将这项记录从全局媒体库移除。会话中仍引用的文件会保留。",
                                onConfirm: () => onDeleteMediaItem(item.id),
                              })}
                              aria-label="从媒体库删除"
                              title="从媒体库删除"
                              className="grid h-7 w-7 place-items-center rounded-lg text-muted transition hover:bg-danger/10 hover:text-danger"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </Section>
            <Section title="备份与恢复">
              <div className="rounded-2xl border border-line bg-surface px-3.5 py-3">
                <p className="text-xs leading-5 text-muted">
                  导出全部会话（含归档）、设置与技能为 JSON 备份文件；不包含服务商配置与 API Key。
                  导入会替换当前数据，并先尝试自动保存一份当前备份。
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={backupBusy || !onExportBackup}
                    onClick={async () => {
                      if (!onExportBackup) return;
                      setBackupBusy(true);
                      setBackupNotice("");
                      try {
                        await onExportBackup();
                        setBackupNotice("备份导出操作已完成，请到系统下载目录查看文件。");
                      } finally {
                        setBackupBusy(false);
                      }
                    }}
                    className="h-9 rounded-xl bg-accent px-3 text-xs font-medium text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {backupBusy ? "处理中…" : "导出备份"}
                  </button>
                  <button
                    type="button"
                    disabled={backupBusy || !onImportBackup}
                    onClick={async () => {
                      if (!onImportBackup) return;
                      setBackupBusy(true);
                      setBackupNotice("");
                      try {
                        await onImportBackup();
                        setBackupNotice("备份导入操作已完成。");
                      } finally {
                        setBackupBusy(false);
                      }
                    }}
                    className="h-9 rounded-xl border border-line px-3 text-xs font-medium text-ink transition hover:bg-black/[0.04] disabled:cursor-not-allowed disabled:opacity-50 dark:hover:bg-white/[0.06]"
                  >
                    导入备份
                  </button>
                </div>
                {backupNotice ? (
                  <p role="status" className="mt-2 text-[11px] leading-5 text-muted">
                    {backupNotice}
                  </p>
                ) : null}
              </div>
            </Section>
          </>
        ) : null}

        {group === "permissions" ? (
          <>
            <Section title="已授权目录">
              <div className="space-y-3 rounded-2xl border border-line bg-surface px-3.5 py-3">
                <p className="text-xs leading-5 text-muted">
                  模型只能读取或修改这里列出的目录。每次操作仍会按照下方的权限策略询问你；目录通过系统文件选择器（SAF）授权，不需要「所有文件访问」权限。
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={directoryBusy}
                    onClick={() => void handlePickDirectory()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3 py-2 text-xs font-medium text-white transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
                    添加目录
                  </button>
                  <button
                    type="button"
                    disabled={directoryBusy || directories.length === 0}
                    onClick={() => void handleVerifyDirectories()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-line px-3 py-2 text-xs font-medium text-ink transition hover:bg-black/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50 dark:hover:bg-white/[0.06]"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    校验授权
                  </button>
                </div>
                {directories.length === 0 ? (
                  <p className="text-[11px] leading-5 text-faint">
                    还没有授权目录。添加后，模型才能按你的要求读取或写入其中的文件。
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {directories.map((directory) => (
                      <li
                        key={directory.uri}
                        className="flex items-center justify-between gap-2 rounded-xl border border-line/70 bg-canvas px-3 py-2"
                      >
                        <div className="min-w-0">
                          <p className="flex items-center gap-1.5 text-xs font-medium text-ink">
                            <FolderOpen className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                            {directory.name}
                          </p>
                          <p className="mt-0.5 truncate text-[10px] text-faint" title={directory.uri}>
                            {directory.uri}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => onRemoveDirectory(directory.uri)}
                          aria-label={`移除授权目录：${directory.name}`}
                          className="shrink-0 rounded-lg p-1.5 text-muted transition hover:bg-black/5 hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:hover:bg-white/10"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {directoryNotice ? (
                  <p className="text-[11px] leading-5 text-muted" role="status">
                    {directoryNotice}
                  </p>
                ) : null}
              </div>
            </Section>
            <Section title="操作权限">
              <div className="space-y-3 rounded-2xl border border-line bg-surface px-3.5 py-3">
                <p className="text-xs leading-5 text-muted">
                  决定模型调用工具读写文件前是否需要你确认；生成图片、视频和办公文档不需要目录授权，生成结果始终会显示在对话中。
                </p>
              <label className="flex items-center justify-between gap-3 text-xs text-ink">
                读取本地文件
                <Select
                  value={settings.fileReadPolicy ?? "ask"}
                  onChange={(value) =>
                    onChange({ fileReadPolicy: value as PermissionPolicy })
                  }
                  options={POLICY_OPTIONS.map((option) => ({
                    value: option.value,
                    label: option.label,
                  }))}
                  title="读取本地文件"
                  className="h-9 w-auto px-2.5 text-xs"
                />
              </label>
              <label className="flex items-center justify-between gap-3 text-xs text-ink">
                修改与保存文件
                <Select
                  value={settings.fileWritePolicy ?? "ask"}
                  onChange={(value) =>
                    onChange({ fileWritePolicy: value as PermissionPolicy })
                  }
                  options={POLICY_OPTIONS.map((option) => ({
                    value: option.value,
                    label: option.label,
                  }))}
                  title="修改与保存文件"
                  className="h-9 w-auto px-2.5 text-xs"
                />
              </label>
              <p className="text-[11px] leading-5 text-faint">
                「始终允许」只对已授权目录内的对应操作生效；「禁止」会拒绝所有此类工具调用。删除和重命名也属于写操作。
              </p>
            </div>
            </Section>
            <Section title="系统与后台">
              <div className="space-y-3 rounded-2xl border border-line bg-surface px-3.5 py-3">
                <p className="text-xs leading-5 text-muted">
                  长任务（生图、生视频、下载等）运行时会显示前台通知。建议允许通知并把 Lume 加入电池优化白名单，避免切到后台时被系统中断。
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      void requestNotificationPermission()
                        .then((granted) =>
                          setSystemNotice(
                            granted
                              ? "通知权限已开启。"
                              : "通知权限未开启，长任务运行期间可能看不到进度通知。",
                          ),
                        )
                        .catch((error: unknown) =>
                          setSystemNotice(
                            error instanceof Error ? error.message : "无法申请通知权限。",
                          ),
                        )
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl border border-line px-3 py-2 text-xs font-medium text-ink transition hover:bg-black/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:hover:bg-white/[0.06]"
                  >
                    <Bell className="h-3.5 w-3.5" aria-hidden="true" />
                    通知权限
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSystemNotice(
                        batteryIgnoring === true
                          ? "已忽略电池优化。"
                          : "请在弹出的系统页面中把 Lume 设为不受电池优化限制。",
                      );
                      void openSystemSettings("battery").catch((error: unknown) =>
                        setSystemNotice(
                          error instanceof Error ? error.message : "无法打开电池优化设置。",
                        ),
                      );
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-line px-3 py-2 text-xs font-medium text-ink transition hover:bg-black/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:hover:bg-white/[0.06]"
                  >
                    <BatteryCharging className="h-3.5 w-3.5" aria-hidden="true" />
                    {batteryIgnoring === true ? "电池优化：已忽略" : "电池优化"}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSystemNotice("请在弹出的系统页面中允许 Lume 自启动/后台运行。");
                      void openSystemSettings("autostart").catch((error: unknown) =>
                        setSystemNotice(
                          error instanceof Error ? error.message : "无法打开自启动设置。",
                        ),
                      );
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-line px-3 py-2 text-xs font-medium text-ink transition hover:bg-black/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:hover:bg-white/[0.06]"
                  >
                    <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
                    自启动设置
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => void openSystemSettings("app")}
                  className="text-[11px] font-medium text-accent underline-offset-2 hover:underline"
                >
                  打开 Lume 的应用设置
                </button>
                {systemNotice ? (
                  <p className="text-[11px] leading-5 text-muted" role="status">
                    {systemNotice}
                  </p>
                ) : null}
              </div>
            </Section>
            <Section title="权限与隐私审计">
              <div className="space-y-3 rounded-2xl border border-line bg-surface px-3.5 py-3">
                <p className="text-xs leading-5 text-muted">
                  记录最近的目录授权、文件读写确认、备份、更新与隐私设置操作，最多保留 200 条；仅保存在本机，可随时导出或清空。
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={auditBusy}
                    onClick={() => void handleExportAudit()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3 py-2 text-xs font-medium text-white transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    导出审计日志
                  </button>
                  <button
                    type="button"
                    disabled={auditBusy || auditEntries.length === 0}
                    onClick={handleClearAudit}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-line px-3 py-2 text-xs font-medium text-ink transition hover:bg-black/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50 dark:hover:bg-white/[0.06]"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    清空记录
                  </button>
                  <button
                    type="button"
                    disabled={auditBusy || !onRevokeAllAuthorizations}
                    onClick={() => void handleRevokeAll()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-danger/30 px-3 py-2 text-xs font-medium text-danger transition hover:bg-danger/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <ShieldOff className="h-3.5 w-3.5" aria-hidden="true" />
                    撤销全部授权
                  </button>
                </div>
                {auditNotice ? (
                  <p className="break-words text-[11px] leading-5 text-muted" role="status">
                    {auditNotice}
                  </p>
                ) : null}
                {auditEntries.length === 0 ? (
                  <p className="text-[11px] leading-5 text-faint">还没有权限与隐私相关记录。</p>
                ) : (
                  <ul className="space-y-1.5">
                    {auditEntries.slice(0, 12).map((entry) => (
                      <li
                        key={entry.id}
                        className="rounded-xl border border-line/70 bg-canvas px-3 py-2 text-[11px] leading-5"
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={clsx(
                              "rounded-md px-1.5 py-0.5 text-[10px] font-medium",
                              entry.outcome === "denied" || entry.outcome === "error"
                                ? "bg-danger/10 text-danger"
                                : entry.outcome === "allowed"
                                  ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                                  : "bg-accent-soft text-accent",
                            )}
                          >
                            {entry.outcome === "allowed"
                              ? "已允许"
                              : entry.outcome === "denied"
                                ? "已拒绝"
                                : entry.outcome === "error"
                                  ? "出错"
                                  : "信息"}
                          </span>
                          <span className="font-medium text-ink">
                            {AUDIT_KIND_LABELS[entry.kind] ?? entry.kind} · {entry.action}
                          </span>
                          <span className="ml-auto text-faint">
                            {new Date(entry.at).toLocaleString("zh-CN", { hour12: false })}
                          </span>
                        </div>
                        {entry.detail ? (
                          <p className="mt-1 break-words text-muted">{entry.detail}</p>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                )}
                {auditEntries.length > 12 ? (
                  <p className="text-[11px] text-faint">
                    仅显示最近 12 条；导出审计日志可查看全部 {auditEntries.length} 条记录。
                  </p>
                ) : null}
              </div>
            </Section>
          </>
        ) : null}

        {group === "about" ? (
          <>
            <Section title="当前版本">
              <div className="rounded-2xl border border-line bg-surface px-3.5 py-3 text-sm">
                <p className="font-medium text-ink">Lume Chat v{APP_VERSION}</p>
                <p className="mt-1 text-[11px] leading-5 text-muted">作者：{APP_AUTHOR}</p>
              </div>
            </Section>
            {onReplayOnboarding ? (
              <Section title="新手引导">
                <div className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-surface px-3.5 py-3">
                  <div className="min-w-0">
                    <p className="text-[13px] font-medium text-ink">首次启动引导</p>
                    <p className="mt-1 text-[11px] leading-5 text-muted">
                      重新查看隐私说明、权限申请与服务商配置步骤。
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onReplayOnboarding}
                    className="shrink-0 rounded-xl border border-line px-3 py-2 text-xs font-medium text-ink transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    查看引导
                  </button>
                </div>
              </Section>
            ) : null}
            {onOpenGuide ? (
              <Section title="使用说明">
                <div className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-surface px-3.5 py-3">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 text-[13px] font-medium text-ink">
                      <BookOpen className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                      新手使用说明
                    </p>
                    <p className="mt-1 text-[11px] leading-5 text-muted">
                      四页快速了解模型配置、对话、生图生视频、文档插件与隐私数据。
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenGuide}
                    className="shrink-0 rounded-xl border border-line px-3 py-2 text-xs font-medium text-ink transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    查看说明
                  </button>
                </div>
              </Section>
            ) : null}
            <Section title="诊断日志">
              <div className="rounded-2xl border border-line bg-surface px-3.5 py-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 text-[13px] font-medium text-ink">
                      <FileText className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                      导出诊断日志
                    </p>
                    <p className="mt-1 text-[11px] leading-5 text-muted">
                      生成最近的前端错误、网络失败与模型切换记录，自动隐藏 API Key、令牌与 base64 数据；文件保存到系统下载目录，不会上传。
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={exportingDiagnostics}
                  onClick={() => void handleExportDiagnostics()}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-accent px-3 py-2 text-xs font-medium text-white transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  {exportingDiagnostics ? "正在导出…" : "导出诊断日志"}
                </button>
                {diagnosticsMessage ? (
                  <p className="mt-2 break-words text-[11px] leading-5 text-muted" role="status">
                    {diagnosticsMessage}
                  </p>
                ) : null}
              </div>
            </Section>
            <Section title="更新源与检查更新">
              <div className="mb-3">
                <label
                  htmlFor="settings-update-channel"
                  className="mb-1 block text-[11px] font-medium text-muted"
                >
                  版本渠道
                </label>
                <Select
                  id="settings-update-channel"
                  value={settings.updateChannel ?? "stable"}
                  onChange={(value) =>
                    onChange({ updateChannel: value === "beta" ? "beta" : "stable" })
                  }
                  options={UPDATE_CHANNEL_OPTIONS.map((option) => ({
                    value: option.value,
                    label: `${option.label}（${option.hint}）`,
                  }))}
                  title="版本渠道"
                  className="h-10 px-3 text-xs leading-5"
                />
                <p className="mt-2 text-[11px] leading-5 text-faint">
                  默认 GitHub 源会按渠道筛选：正式版只看非预发布，预览版包含预发布。
                </p>
              </div>
              <label htmlFor="settings-update-source" className="sr-only">
                更新源地址
              </label>
              <input
                id="settings-update-source"
                type="url"
                value={settings.updateSource ?? ""}
                onChange={(event) => onChange({ updateSource: event.target.value })}
                placeholder={DEFAULT_UPDATE_SOURCE}
                className="w-full rounded-xl border border-line bg-surface px-3 py-2.5 text-xs leading-5 text-ink outline-none transition placeholder:text-faint focus:border-accent focus-visible:ring-2 focus-visible:ring-accent"
              />
              <p className="mt-2 text-[11px] leading-5 text-faint">
                支持 GitHub Release 列表/单个 Release JSON、版本信息 JSON 或纯版本号文本。留空使用默认更新源。
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={checking}
                  onClick={() => void handleCheckUpdate()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3 py-2 text-xs font-medium text-white transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <RefreshCw className={clsx("h-3.5 w-3.5", checking && "animate-spin")} aria-hidden="true" />
                  {checking ? "正在检查…" : "检查更新"}
                </button>
                {updateInfo ? (
                  <span className="text-[11px] text-muted">
                    上次检查{updateInfo.channel
                      ? `（${updateInfo.channel === "beta" ? "预览版" : "正式版"}）`
                      : ""}
                    ：v{updateInfo.version}
                    {updateAvailable ? "（有更新）" : "（已是最新）"}
                  </span>
                ) : null}
              </div>
              {checkMessage ? (
                <p className="mt-2 text-[11px] leading-5 text-muted" role="status">
                  {checkMessage}
                </p>
              ) : null}
            </Section>
            {updateInfo && updateAvailable ? (
              <section className="rounded-2xl border border-accent/30 bg-accent-soft/60 px-3.5 py-3">
                <h3 className="text-sm font-medium text-ink">发现新版本 v{updateInfo.version}</h3>
                <div className="mt-1.5 space-y-1 text-[11px] leading-5 text-muted">
                  {updateInfo.fileName ? <p>安装包：{updateInfo.fileName}</p> : null}
                  {typeof updateInfo.size === "number" && updateInfo.size > 0 ? (
                    <p>大小：{formatByteSize(updateInfo.size)}</p>
                  ) : null}
                  {updateInfo.sha256 ? (
                    <p className="break-all">
                      SHA-256：{updateInfo.sha256.slice(0, 16)}…{updateInfo.sha256.slice(-12)}
                    </p>
                  ) : (
                    <p className="text-amber-700 dark:text-amber-300">
                      此更新源未提供 SHA-256 校验值，应用内直接安装已禁用，请手动下载并自行核对文件。
                    </p>
                  )}
                </div>
                {updateInfo.notes ? (
                  <p className="mt-2 max-h-40 overflow-y-auto whitespace-pre-wrap break-words text-[11px] leading-5 text-muted">
                    {updateInfo.notes}
                  </p>
                ) : null}
                {updateProgress && (updateDownloading || updateProgress.phase === "verifying") ? (
                  <div className="mt-3 space-y-1.5">
                    <p className="text-[11px] leading-5 text-muted" role="status">
                      {formatUpdateProgress(updateProgress)}
                    </p>
                    <div className="h-1.5 overflow-hidden rounded-full bg-black/10 dark:bg-white/15">
                      <div
                        className="h-full rounded-full bg-accent transition-[width]"
                        style={{
                          width: `${
                            updateProgress.phase === "verifying"
                              ? 100
                              : Math.max(0, Math.min(100, updateProgress.percent ?? 0))
                          }%`,
                        }}
                      />
                    </div>
                  </div>
                ) : null}
                {updateNotice ? (
                  <p className="mt-2 flex items-start gap-1.5 break-words text-[11px] leading-5 text-emerald-700 dark:text-emerald-400" role="status">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    {updateNotice}
                  </p>
                ) : null}
                {updateError ? (
                  <p className="mt-2 flex items-start gap-1.5 break-words text-[11px] leading-5 text-danger" role="alert">
                    <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    {updateError}
                  </p>
                ) : null}
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {updateInfo.sha256 ? (
                    updateFilePath ? (
                      <button
                        type="button"
                        disabled={installingUpdate}
                        onClick={() => void handleInstallUpdate()}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3 py-2 text-xs font-medium text-white transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                        {installingUpdate ? "正在打开安装器…" : "安装更新"}
                      </button>
                    ) : updateDownloading ? (
                      <button
                        type="button"
                        onClick={() => void handleCancelUpdate()}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-line px-3 py-2 text-xs font-medium text-ink transition hover:bg-black/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:hover:bg-white/[0.06]"
                      >
                        <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        取消下载
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleDownloadUpdate()}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3 py-2 text-xs font-medium text-white transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        下载并校验安装包
                      </button>
                    )
                  ) : null}
                  {updateInfo.url ? (
                    <a
                      href={updateInfo.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-xl border border-line px-3 py-2 text-xs font-medium text-ink transition hover:bg-black/[0.04] dark:hover:bg-white/[0.06]"
                    >
                      {updateInfo.sha256 ? "前往下载页" : "手动下载"}
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </a>
                  ) : null}
                </div>
              </section>
            ) : null}
            <div className="rounded-2xl bg-surface px-3.5 py-3 text-[11px] leading-5 text-muted">
              应用不会静默下载或自动安装更新。下载会先校验 SHA-256；安装前仍需你在系统安装器中确认。覆盖安装通常不会清除本机会话和服务商配置。
            </div>
          </>
        ) : null}
        </div>
      </div>
      <MediaPreviewOverlay
        item={previewMedia}
        onClose={() => setPreviewMedia(null)}
      />
      {dialog}
    </FullScreenPage>
  );
}
