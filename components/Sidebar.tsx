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
  ImageIcon,
  MessageSquare,
  Monitor,
  Moon,
  Pencil,
  Plus,
  Puzzle,
  Settings,
  Smartphone,
  Sparkles,
  Sun,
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
  onOpenPage: (page: "plugins" | "skills") => void;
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
  onOpenPage,
  onOpenSettings,
  onToggleTheme,
  onToggleDesktopMode,
}: SidebarProps) {
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [titleDraft, setTitleDraft] = useState("");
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
  const activeConversations = conversations.filter(
    (conversation) => !conversation.archived,
  );
  const archivedCount = conversations.filter(
    (conversation) => conversation.archived,
  ).length;
  const grouped = KIND_ORDER.map((kind) => ({
    kind,
    meta: KIND_META[kind],
    items: activeConversations
      .filter((conversation) => conversation.kind === kind)
      .sort((a, b) => b.updatedAt - a.updatedAt),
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
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() => {
                onOpenPage("plugins");
                onClose();
              }}
              className="flex flex-col items-center gap-1 rounded-xl px-1 py-2 text-[11px] text-muted transition hover:bg-black/[0.04] hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:hover:bg-white/[0.05]"
            >
              <Puzzle className="h-4 w-4" aria-hidden="true" />
              插件
            </button>
            <button
              type="button"
              onClick={() => {
                onOpenPage("skills");
                onClose();
              }}
              className="flex flex-col items-center gap-1 rounded-xl px-1 py-2 text-[11px] text-muted transition hover:bg-black/[0.04] hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:hover:bg-white/[0.05]"
            >
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              技能
            </button>
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  onOpenSettings();
                  onClose();
                }}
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
                                  onClick={() => onSelect(conversation.id)}
                                  aria-current={active ? "page" : undefined}
                                  title={emptyLabel(conversation.kind, conversation)}
                                  className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2.5 pr-[5.7rem] text-left text-sm text-ink outline-none focus-visible:ring-2 focus-visible:ring-accent"
                                >
                                  {generating ? (
                                    <span
                                      className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-accent"
                                      aria-hidden="true"
                                    />
                                  ) : null}
                                  <span className="min-w-0 flex-1 truncate">
                                    {emptyLabel(conversation.kind, conversation)}
                                  </span>
                                </button>
                                <div className="absolute right-1.5 top-1/2 flex -translate-y-1/2 items-center gap-0.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
                                  <button
                                    type="button"
                                    aria-label={`重命名会话：${emptyLabel(conversation.kind, conversation)}`}
                                    title="重命名"
                                    onClick={() => beginRename(conversation)}
                                    className="grid h-7 w-7 place-items-center rounded-lg text-faint transition hover:bg-black/5 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:hover:bg-white/10"
                                  >
                                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                                  </button>
                                  <button
                                    type="button"
                                    aria-label={`归档会话：${emptyLabel(conversation.kind, conversation)}`}
                                    title="归档"
                                    onClick={() => onArchive(conversation.id)}
                                    className="grid h-7 w-7 place-items-center rounded-lg text-faint transition hover:bg-black/5 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:hover:bg-white/10"
                                  >
                                    <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                                  </button>
                                  <button
                                    type="button"
                                    aria-label={`删除会话：${emptyLabel(conversation.kind, conversation)}`}
                                    title="删除"
                                    onClick={() => onRequestDelete(conversation.id)}
                                    className="grid h-7 w-7 place-items-center rounded-lg text-faint transition hover:bg-danger/10 hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  </button>
                                </div>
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
              onClick={() => {
                onOpenSettings("archive");
                onClose();
              }}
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
