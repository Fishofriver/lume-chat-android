"use client";

import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from "react";
import {
  Archive,
  Check,
  CheckSquare,
  FolderOpen,
  ImageIcon,
  ListChecks,
  MessageSquare,
  Monitor,
  Moon,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Puzzle,
  Search,
  Settings,
  Smartphone,
  Sparkles,
  Sun,
  Tag,
  Trash2,
  Video,
  X,
} from "lucide-react";
import { clsx } from "clsx";

import { LogoMark } from "@/components/Logo";
import { useBackHandler } from "@/lib/client/back";
import {
  useHorizontalSwipe,
  ZERO_GESTURE_INSETS,
  type GestureInsets,
  type SwipeEndInfo,
  type SwipeInfo,
} from "@/lib/client/use-swipe-gesture";
import { useMediaQuery } from "@/lib/client/use-media-query";
import type { Conversation, ConversationKind, Theme } from "@/lib/types";

interface SidebarProps {
  conversations: Conversation[];
  activeId: string;
  open: boolean;
  isDesktop: boolean;
  busy: boolean;
  generatingConversationId: string | null;
  theme: Theme;
  desktopMode: boolean;
  desktopDisabled?: boolean;
  privacyMode?: boolean;
  updateAvailable?: boolean;
  gestureInsets?: GestureInsets;
  asideRef?: RefObject<HTMLElement | null>;
  overlayRef?: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
  onSelect: (id: string) => void;
  onNewChat: () => void;
  onRename: (id: string, title: string) => void;
  onRequestDelete: (id: string) => void;
  onArchive: (id: string) => void;
  onTogglePin?: (id: string) => void;
  onSetTags?: (id: string, tags: string[]) => void;
  onBatchArchive?: (ids: string[]) => void;
  onBatchDelete?: (ids: string[]) => void;
  skillsCount?: number;
  onOpenPage: (page: "plugins" | "skills" | "files") => void;
  onOpenSettings: (group?: "appearance" | "models" | "presets" | "archive" | "permissions" | "about") => void;
  onToggleTheme: () => void;
  onToggleDesktopMode: () => void;
}

const KIND_ORDER: ConversationKind[] = ["chat", "image", "video"];

const KIND_META: Record<
  ConversationKind,
  { label: string; icon: typeof MessageSquare }
> = {
  chat: { label: "对话", icon: MessageSquare },
  image: { label: "生图", icon: ImageIcon },
  video: { label: "生视频", icon: Video },
};

function emptyLabel(kind: ConversationKind, conversation: Conversation) {
  if (conversation.title && conversation.title !== "新对话") return conversation.title;
  if (kind === "chat") return "新对话";
  if (kind === "image") return "新的生图";
  return "新的生视频";
}

export function Sidebar({
  conversations,
  activeId,
  open,
  isDesktop,
  busy,
  generatingConversationId,
  theme,
  desktopMode,
  desktopDisabled = false,
  privacyMode = false,
  updateAvailable = false,
  gestureInsets = ZERO_GESTURE_INSETS,
  asideRef,
  overlayRef,
  onClose,
  onSelect,
  onNewChat,
  onRename,
  onRequestDelete,
  onArchive,
  onTogglePin,
  onSetTags,
  onBatchArchive,
  onBatchDelete,
  skillsCount,
  onOpenPage,
  onOpenSettings,
  onToggleTheme,
  onToggleDesktopMode,
}: SidebarProps) {
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [titleDraft, setTitleDraft] = useState("");
  const displayTitle = (conversation: Conversation) =>
    privacyMode ? "隐藏的会话" : emptyLabel(conversation.kind, conversation);
  const [taggingId, setTaggingId] = useState<string | null>(null);
  const [tagDraft, setTagDraft] = useState("");
  const [query, setQuery] = useState("");
  const [tagFilter, setTagFilter] = useState("");
  const [batchMode, setBatchMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const localAsideRef = useRef<HTMLElement>(null);
  const localOverlayRef = useRef<HTMLButtonElement>(null);
  const sidebarAsideRef = asideRef ?? localAsideRef;
  const sidebarOverlayRef = overlayRef ?? localOverlayRef;
  const dragTimerRef = useRef<number | null>(null);
  const interactive = isDesktop || open;
  const systemDark = useMediaQuery("(prefers-color-scheme: dark)");
  const dark = theme === "dark" || (theme === "system" && systemDark);
  const themeLabel = `切换到${dark ? "浅色" : "深色"}主题`;
  const showDesktopToggle = !isDesktop || desktopMode;
  const allActiveConversations = conversations.filter(
    (conversation) => !conversation.archived,
  );
  const allTags = Array.from(
    new Set(allActiveConversations.flatMap((conversation) => conversation.tags ?? [])),
  ).sort((a, b) => a.localeCompare(b, "zh-CN"));
  const normalizedQuery = query.trim().toLowerCase();
  const activeConversations = allActiveConversations.filter((conversation) => {
    if (tagFilter && !(conversation.tags ?? []).includes(tagFilter)) return false;
    if (!normalizedQuery) return true;
    if (conversation.title.toLowerCase().includes(normalizedQuery)) return true;
    if ((conversation.tags ?? []).some((tag) => tag.toLowerCase().includes(normalizedQuery))) {
      return true;
    }
    if (conversation.kind !== "chat") return false;
    return conversation.messages.some((message) =>
      message.content.toLowerCase().includes(normalizedQuery),
    );
  });
  const archivedCount = conversations.filter(
    (conversation) => conversation.archived,
  ).length;
  const grouped = KIND_ORDER.map((kind) => ({
    kind,
    meta: KIND_META[kind],
    items: activeConversations
      .filter((conversation) => conversation.kind === kind)
      .sort((a, b) => {
        const pinDiff = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
        return pinDiff !== 0 ? pinDiff : b.updatedAt - a.updatedAt;
      }),
  })).filter((group) => group.items.length > 0);

  useBackHandler(onClose, !isDesktop && open);
  const drawerSwipeHandlers = {
    onSwipeStart: () => {
      const aside = sidebarAsideRef.current;
      const overlay = sidebarOverlayRef.current;
      if (dragTimerRef.current !== null) {
        window.clearTimeout(dragTimerRef.current);
        dragTimerRef.current = null;
      }
      if (aside) aside.style.transition = "none";
      if (overlay) overlay.style.transition = "none";
    },
    onSwipeMove: ({ deltaX }: SwipeInfo) => {
      const aside = sidebarAsideRef.current;
      const overlay = sidebarOverlayRef.current;
      if (!aside) return;
      const width = aside.offsetWidth || 288;
      const offset = Math.min(0, Math.max(-width, deltaX));
      aside.style.transform = `translateX(${offset}px)`;
      if (overlay) {
        overlay.style.opacity = String(Math.max(0, 1 + offset / width));
      }
    },
    onSwipeEnd: ({ direction, committed }: SwipeEndInfo) => {
      const aside = sidebarAsideRef.current;
      const overlay = sidebarOverlayRef.current;
      if (!aside) return;
      const closing = committed && direction === "left";
      if (dragTimerRef.current !== null) {
        window.clearTimeout(dragTimerRef.current);
      }
      aside.style.transition =
        "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)";
      if (overlay) {
        overlay.style.transition = "opacity 200ms ease-out";
        overlay.style.opacity = closing ? "0" : "1";
      }
      if (closing) {
        aside.style.transform = "translateX(-100%)";
        onClose();
      } else {
        aside.style.transform = "translateX(0px)";
      }
      dragTimerRef.current = window.setTimeout(() => {
        aside.style.removeProperty("transition");
        aside.style.removeProperty("transform");
        if (overlay) {
          overlay.style.removeProperty("transition");
          overlay.style.removeProperty("opacity");
        }
        dragTimerRef.current = null;
      }, 240);
    },
    onSwipeCancel: () => {
      const aside = sidebarAsideRef.current;
      const overlay = sidebarOverlayRef.current;
      if (!aside) return;
      aside.style.transition =
        "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)";
      aside.style.transform = "translateX(0px)";
      if (overlay) {
        overlay.style.transition = "opacity 200ms ease-out";
        overlay.style.opacity = "1";
      }
      if (dragTimerRef.current !== null) {
        window.clearTimeout(dragTimerRef.current);
      }
      dragTimerRef.current = window.setTimeout(() => {
        aside.style.removeProperty("transition");
        aside.style.removeProperty("transform");
        if (overlay) {
          overlay.style.removeProperty("transition");
          overlay.style.removeProperty("opacity");
        }
        dragTimerRef.current = null;
      }, 240);
    },
  };
  useHorizontalSwipe({
    enabled: !isDesktop && open,
    targetRef: sidebarAsideRef,
    insets: gestureInsets,
    ...drawerSwipeHandlers,
  });
  useHorizontalSwipe({
    enabled: !isDesktop && open,
    targetRef: sidebarOverlayRef,
    insets: gestureInsets,
    ...drawerSwipeHandlers,
  });

  useEffect(() => {
    setRenamingId(null);
  }, [activeId]);

  useEffect(() => {
    return () => {
      if (dragTimerRef.current !== null) {
        window.clearTimeout(dragTimerRef.current);
      }
    };
  }, []);

  function beginRename(conversation: Conversation) {
    setRenamingId(conversation.id);
    setTitleDraft(conversation.title);
  }

  function cancelRename() {
    setRenamingId(null);
    setTitleDraft("");
  }

  function saveRename(id: string) {
    const value = titleDraft.trim();
    if (value) onRename(id, value);
    cancelRename();
  }

  function beginTagEdit(conversation: Conversation) {
    setTaggingId(conversation.id);
    setTagDraft((conversation.tags ?? []).join(", "));
  }

  function saveTagEdit(id: string) {
    const tags = Array.from(
      new Set(
        tagDraft
          .split(/[,，]/)
          .map((item) => item.trim())
          .filter(Boolean)
          .slice(0, 8),
      ),
    );
    onSetTags?.(id, tags);
    setTaggingId(null);
    setTagDraft("");
  }

  function handleTagKeyDown(event: KeyboardEvent<HTMLInputElement>, id: string) {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Enter") {
      event.preventDefault();
      saveTagEdit(id);
    } else if (event.key === "Escape") {
      event.preventDefault();
      setTaggingId(null);
      setTagDraft("");
    }
  }

  function toggleSelected(id: string) {
    setSelectedIds((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function finishBatchMode() {
    setBatchMode(false);
    setSelectedIds(new Set());
  }

  function handleRenameKeyDown(event: KeyboardEvent<HTMLInputElement>, id: string) {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Enter") {
      event.preventDefault();
      saveRename(id);
    } else if (event.key === "Escape") {
      event.preventDefault();
      cancelRename();
    }
  }

  return (
    <>
      {!isDesktop && (
        <button
          ref={sidebarOverlayRef}
          type="button"
          aria-label="关闭会话列表"
          onClick={onClose}
          tabIndex={open ? 0 : -1}
          aria-hidden={!open}
          className={clsx(
            "fixed inset-0 z-30 bg-black/40 backdrop-blur-[1px] transition-opacity duration-200 lg:hidden",
            open ? "opacity-100" : "pointer-events-none opacity-0",
          )}
        />
      )}

      <aside
        ref={sidebarAsideRef}
        aria-label="会话侧栏"
        aria-hidden={!interactive}
        inert={!interactive}
        className={clsx(
          "fixed inset-y-0 left-0 z-40 flex w-72 shrink-0 flex-col border-r border-line/80 bg-sidebar transition-transform duration-200 ease-out lg:static lg:z-auto lg:translate-x-0",
          open ? "translate-x-0" : "-translate-x-full",
          !isDesktop && "touch-pan-y",
        )}
      >
        <div className="flex items-center justify-between px-4 pb-1 pt-5">
          <div className="flex items-center gap-2.5">
            <LogoMark />
            <div>
              <div className="text-[15px] font-semibold tracking-[-0.02em] text-ink">
                Lume
              </div>
              <div className="text-[10px] uppercase tracking-[0.16em] text-faint">
                quiet workspace
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭会话列表"
            className="grid h-8 w-8 place-items-center rounded-lg text-muted transition hover:bg-black/5 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent lg:hidden dark:hover:bg-white/[0.07]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-2 px-3 pb-2 pt-4">
          <button
            type="button"
            onClick={onNewChat}
            disabled={busy}
            aria-label="新建对话"
            className="flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-accent px-3 text-sm font-medium text-white shadow-sm transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-sidebar disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            新对话
          </button>
          <div className="grid grid-cols-4 gap-1.5">
            <button
              type="button"
              onClick={() => onOpenPage("plugins")}
              className="flex flex-col items-center gap-1 rounded-xl px-1 py-2 text-[11px] text-muted transition hover:bg-black/[0.04] hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:hover:bg-white/[0.05]"
            >
              <Puzzle className="h-4 w-4" aria-hidden="true" />
              插件
            </button>
            <button
              type="button"
              onClick={() => onOpenPage("skills")}
              aria-label={
                skillsCount ? `打开技能（已启用 ${skillsCount} 个）` : "打开技能"
              }
              className="flex flex-col items-center gap-1 rounded-xl px-1 py-2 text-[11px] text-muted transition hover:bg-black/[0.04] hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:hover:bg-white/[0.05]"
            >
              <span className="relative">
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                {skillsCount ? (
                  <span className="absolute -right-2.5 -top-1.5 min-w-[14px] rounded-full bg-accent px-1 text-center text-[9px] font-semibold leading-[14px] text-white">
                    {skillsCount > 99 ? "99+" : skillsCount}
                  </span>
                ) : null}
              </span>
              技能
            </button>
            <button
              type="button"
              onClick={() => onOpenPage("files")}
              className="flex flex-col items-center gap-1 rounded-xl px-1 py-2 text-[11px] text-muted transition hover:bg-black/[0.04] hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:hover:bg-white/[0.05]"
            >
              <FolderOpen className="h-4 w-4" aria-hidden="true" />
              文件
            </button>
            <div className="relative">
              <button
                type="button"
                onClick={() => onOpenSettings()}
                aria-label={updateAvailable ? "打开设置（有新版本）" : "打开设置"}
                title={updateAvailable ? "设置（发现新版本）" : "设置"}
                className="flex h-full w-full flex-col items-center gap-1 rounded-xl px-1 py-2 text-[11px] text-muted transition hover:bg-black/[0.04] hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:hover:bg-white/[0.05]"
              >
                <Settings className="h-4 w-4" aria-hidden="true" />
                设置
              </button>
              {updateAvailable ? (
                <span
                  className="pointer-events-none absolute right-3 top-1 h-2 w-2 rounded-full bg-danger ring-2 ring-sidebar"
                  aria-label="有新版本可用"
                />
              ) : null}
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={themeLabel}
              title={themeLabel}
              className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg border border-line/70 bg-surface/60 px-2 text-[11px] text-muted transition hover:border-accent/40 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              {dark ? (
                <Moon className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Sun className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {dark ? "深色" : "浅色"}
            </button>
            {showDesktopToggle ? (
              <button
                type="button"
                onClick={() => {
                  if (!desktopDisabled) onToggleDesktopMode();
                }}
                disabled={desktopDisabled}
                aria-pressed={desktopMode}
                aria-label={
                  desktopMode ? "退出电脑界面，回到手机界面" : "切换到电脑界面"
                }
                title={
                  desktopDisabled
                    ? "正在生成回复，结束后可切换界面模式"
                    : desktopMode
                      ? "退出电脑版"
                      : "电脑版"
                }
                className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg border border-line/70 bg-surface/60 px-2 text-[11px] text-muted transition hover:border-accent/40 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50"
              >
                {desktopMode ? (
                  <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Monitor className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {desktopMode ? "手机版" : "电脑版"}
              </button>
            ) : null}
          </div>
        </div>

        <div className="space-y-2 px-3 pb-2">
          <div className="flex items-center gap-1.5">
            <div className="relative min-w-0 flex-1">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-faint"
                aria-hidden="true"
              />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                aria-label="搜索会话"
                placeholder="搜索会话、标签或内容"
                className="h-8 w-full rounded-lg border border-line/70 bg-surface/60 pl-8 pr-2 text-xs text-ink outline-none placeholder:text-faint focus:border-accent focus-visible:ring-2 focus-visible:ring-accent"
              />
            </div>
            {onBatchArchive || onBatchDelete ? (
              <button
                type="button"
                onClick={() => {
                  if (batchMode) finishBatchMode();
                  else setBatchMode(true);
                }}
                aria-pressed={batchMode}
                aria-label={batchMode ? "退出批量管理" : "批量管理会话"}
                title={batchMode ? "退出批量管理" : "批量管理"}
                className={clsx(
                  "grid h-8 w-8 shrink-0 place-items-center rounded-lg border transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                  batchMode
                    ? "border-accent/50 bg-accent/10 text-accent"
                    : "border-line/70 text-muted hover:text-ink",
                )}
              >
                <ListChecks className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            ) : null}
          </div>
          {allTags.length > 0 ? (
            <div className="flex flex-wrap gap-1">
              <button
                type="button"
                onClick={() => setTagFilter("")}
                className={clsx(
                  "rounded-full border px-2 py-0.5 text-[10px] transition",
                  !tagFilter
                    ? "border-accent/50 bg-accent/10 text-accent"
                    : "border-line/70 text-muted hover:text-ink",
                )}
              >
                全部
              </button>
              {allTags.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => setTagFilter((current) => (current === tag ? "" : tag))}
                  className={clsx(
                    "max-w-[7rem] truncate rounded-full border px-2 py-0.5 text-[10px] transition",
                    tagFilter === tag
                      ? "border-accent/50 bg-accent/10 text-accent"
                      : "border-line/70 text-muted hover:text-ink",
                  )}
                  title={`按标签筛选：${tag}`}
                >
                  #{tag}
                </button>
              ))}
            </div>
          ) : null}
          {batchMode ? (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-line/70 bg-surface/60 px-2 py-1.5 text-[11px] text-muted">
              <span>已选 {selectedIds.size} 项</span>
              <div className="flex items-center gap-1">
                {onBatchArchive ? (
                  <button
                    type="button"
                    disabled={selectedIds.size === 0}
                    onClick={() => {
                      onBatchArchive(Array.from(selectedIds));
                      finishBatchMode();
                    }}
                    className="rounded-md px-2 py-1 text-ink transition hover:bg-black/[0.05] disabled:opacity-40 dark:hover:bg-white/[0.08]"
                  >
                    归档
                  </button>
                ) : null}
                {onBatchDelete ? (
                  <button
                    type="button"
                    disabled={selectedIds.size === 0}
                    onClick={() => {
                      if (
                        window.confirm(`永久删除所选的 ${selectedIds.size} 个会话？`)
                      ) {
                        onBatchDelete(Array.from(selectedIds));
                        finishBatchMode();
                      }
                    }}
                    className="rounded-md px-2 py-1 text-danger transition hover:bg-danger/10 disabled:opacity-40"
                  >
                    删除
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>

        <nav aria-label="会话历史" className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
          {grouped.length === 0 ? (
            <p className="px-2.5 py-3 text-xs leading-5 text-muted">
              还没有会话。点击“新对话”开始。
            </p>
          ) : (
            <div className="space-y-3 pt-1">
              {grouped.map((group) => {
                const Icon = group.meta.icon;
                return (
                  <div key={group.kind}>
                    <div className="flex items-center gap-1.5 px-2.5 pb-1.5 pt-1 text-[11px] font-medium uppercase tracking-[0.13em] text-faint">
                      <Icon className="h-3 w-3" aria-hidden="true" />
                      {group.meta.label}
                    </div>
                    <ul className="space-y-1">
                      {group.items.map((conversation) => {
                        const active = conversation.id === activeId;
                        const renaming = renamingId === conversation.id;
                        const generating =
                          generatingConversationId === conversation.id;
                        return (
                          <li key={conversation.id} className="group relative">
                            {renaming ? (
                              <div className="flex items-center gap-1 rounded-xl border border-accent/50 bg-surface p-1 shadow-sm">
                                <label
                                  htmlFor={`rename-${conversation.id}`}
                                  className="sr-only"
                                >
                                  会话名称
                                </label>
                                <input
                                  id={`rename-${conversation.id}`}
                                  // eslint-disable-next-line jsx-a11y/no-autofocus
                                  autoFocus
                                  value={titleDraft}
                                  onChange={(event) => setTitleDraft(event.target.value)}
                                  onKeyDown={(event) =>
                                    handleRenameKeyDown(event, conversation.id)
                                  }
                                  maxLength={80}
                                  className="min-w-0 flex-1 bg-transparent px-2 py-1.5 text-sm text-ink outline-none placeholder:text-faint"
                                  placeholder="会话名称"
                                />
                                <button
                                  type="button"
                                  aria-label="保存会话名称"
                                  title="保存"
                                  onClick={() => saveRename(conversation.id)}
                                  className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-black/5 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:hover:bg-white/10"
                                >
                                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  aria-label="取消重命名"
                                  title="取消"
                                  onClick={cancelRename}
                                  className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-black/5 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:hover:bg-white/10"
                                >
                                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              </div>
                            ) : taggingId === conversation.id ? (
                              <div className="flex items-center gap-1 rounded-xl border border-accent/50 bg-surface p-1 shadow-sm">
                                <label
                                  htmlFor={`tags-${conversation.id}`}
                                  className="sr-only"
                                >
                                  会话标签
                                </label>
                                <input
                                  id={`tags-${conversation.id}`}
                                  // eslint-disable-next-line jsx-a11y/no-autofocus
                                  autoFocus
                                  value={tagDraft}
                                  onChange={(event) => setTagDraft(event.target.value)}
                                  onKeyDown={(event) =>
                                    handleTagKeyDown(event, conversation.id)
                                  }
                                  className="min-w-0 flex-1 bg-transparent px-2 py-1.5 text-xs text-ink outline-none placeholder:text-faint"
                                  placeholder="标签，用逗号分隔（最多 8 个）"
                                />
                                <button
                                  type="button"
                                  aria-label="保存会话标签"
                                  title="保存"
                                  onClick={() => saveTagEdit(conversation.id)}
                                  className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-black/5 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:hover:bg-white/10"
                                >
                                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  aria-label="取消编辑标签"
                                  title="取消"
                                  onClick={() => {
                                    setTaggingId(null);
                                    setTagDraft("");
                                  }}
                                  className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-black/5 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:hover:bg-white/10"
                                >
                                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              </div>
                            ) : (
                              <div
                                className={clsx(
                                  "relative rounded-xl transition",
                                  active
                                    ? "bg-surface shadow-sm ring-1 ring-line"
                                    : "hover:bg-black/[0.04] dark:hover:bg-white/[0.05]",
                                )}
                              >
                                <button
                                  type="button"
                                  onClick={() =>
                                    batchMode
                                      ? toggleSelected(conversation.id)
                                      : onSelect(conversation.id)
                                  }
                                  aria-current={active ? "page" : undefined}
                                  aria-pressed={batchMode ? selectedIds.has(conversation.id) : undefined}
                                  title={displayTitle(conversation)}
                                  className={clsx(
                                    "flex w-full items-center gap-2 rounded-xl px-2.5 py-2.5 text-left text-sm text-ink outline-none focus-visible:ring-2 focus-visible:ring-accent",
                                    batchMode ? "pr-2.5" : "pr-[9.2rem]",
                                  )}
                                >
                                  {batchMode ? (
                                    <span
                                      className={clsx(
                                        "grid h-4 w-4 shrink-0 place-items-center rounded border transition",
                                        selectedIds.has(conversation.id)
                                          ? "border-accent bg-accent text-white"
                                          : "border-line bg-surface",
                                      )}
                                      aria-hidden="true"
                                    >
                                      {selectedIds.has(conversation.id) ? (
                                        <Check className="h-3 w-3" />
                                      ) : null}
                                    </span>
                                  ) : null}
                                  {generating ? (
                                    <span
                                      className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-accent"
                                      aria-hidden="true"
                                    />
                                  ) : null}
                                  {conversation.pinned && !batchMode ? (
                                    <Pin
                                      className="h-3 w-3 shrink-0 text-accent"
                                      aria-label="已置顶"
                                    />
                                  ) : null}
                                  <span className="min-w-0 flex-1">
                                    <span className="block truncate">
                                      {displayTitle(conversation)}
                                    </span>
                                    {(conversation.tags ?? []).length > 0 ? (
                                      <span className="mt-0.5 flex flex-wrap gap-1">
                                        {(conversation.tags ?? []).slice(0, 3).map((tag) => (
                                          <span
                                            key={tag}
                                            className="max-w-[5.5rem] truncate rounded-full bg-black/[0.05] px-1.5 py-0.5 text-[10px] leading-3 text-muted dark:bg-white/[0.08]"
                                          >
                                            {tag}
                                          </span>
                                        ))}
                                      </span>
                                    ) : null}
                                  </span>
                                </button>
                                {!batchMode ? (
                                <div className="absolute right-1 top-1/2 flex -translate-y-1/2 items-center gap-0.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
                                  {onTogglePin ? (
                                    <button
                                      type="button"
                                      aria-label={`${conversation.pinned ? "取消置顶" : "置顶"}会话：${displayTitle(conversation)}`}
                                      title={conversation.pinned ? "取消置顶" : "置顶"}
                                      onClick={() => onTogglePin(conversation.id)}
                                      className="grid h-7 w-7 place-items-center rounded-lg text-faint transition hover:bg-black/5 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:hover:bg-white/10"
                                    >
                                      {conversation.pinned ? (
                                        <PinOff className="h-3.5 w-3.5" aria-hidden="true" />
                                      ) : (
                                        <Pin className="h-3.5 w-3.5" aria-hidden="true" />
                                      )}
                                    </button>
                                  ) : null}
                                  {onSetTags ? (
                                    <button
                                      type="button"
                                      aria-label={`编辑标签：${displayTitle(conversation)}`}
                                      title="标签"
                                      onClick={() => beginTagEdit(conversation)}
                                      className="grid h-7 w-7 place-items-center rounded-lg text-faint transition hover:bg-black/5 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:hover:bg-white/10"
                                    >
                                      <Tag className="h-3.5 w-3.5" aria-hidden="true" />
                                    </button>
                                  ) : null}
                                  <button
                                    type="button"
                                    aria-label={`重命名会话：${displayTitle(conversation)}`}
                                    title="重命名"
                                    onClick={() => beginRename(conversation)}
                                    className="grid h-7 w-7 place-items-center rounded-lg text-faint transition hover:bg-black/5 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:hover:bg-white/10"
                                  >
                                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                                  </button>
                                  <button
                                    type="button"
                                    aria-label={`归档会话：${displayTitle(conversation)}`}
                                    title="归档"
                                    onClick={() => onArchive(conversation.id)}
                                    className="grid h-7 w-7 place-items-center rounded-lg text-faint transition hover:bg-black/5 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:hover:bg-white/10"
                                  >
                                    <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                                  </button>
                                  <button
                                    type="button"
                                    aria-label={`删除会话：${displayTitle(conversation)}`}
                                    title="删除"
                                    onClick={() => onRequestDelete(conversation.id)}
                                    className="grid h-7 w-7 place-items-center rounded-lg text-faint transition hover:bg-danger/10 hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  </button>
                                </div>
                                ) : null}
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                );
              })}
            </div>
          )}
          {archivedCount > 0 ? (
            <button
              type="button"
              onClick={() => onOpenSettings("archive")}
              className="mt-2 flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs text-muted transition hover:bg-black/[0.04] hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:hover:bg-white/[0.05]"
            >
              <span>已归档会话</span>
              <span className="rounded-full bg-black/[0.05] px-2 py-0.5 text-[10px] dark:bg-white/[0.08]">
                {archivedCount}
              </span>
            </button>
          ) : null}
        </nav>

        <div className="border-t border-line/70 px-4 py-3">
          <div className="flex items-center gap-2 text-[11px] leading-5 text-faint">
            <span
              className="h-1.5 w-1.5 rounded-full bg-emerald-500"
              aria-hidden="true"
            />
            会话仅保存在本机
          </div>
        </div>
      </aside>
    </>
  );
}
