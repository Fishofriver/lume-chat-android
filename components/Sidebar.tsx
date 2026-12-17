"use client";

import { useEffect, useState, type KeyboardEvent } from "react";
import { Check, Pencil, Plus, Trash2, X } from "lucide-react";
import { clsx } from "clsx";

import { LogoMark } from "@/components/Logo";
import { useBackHandler } from "@/lib/client/back";
import type { Conversation } from "@/lib/types";

interface SidebarProps {
  conversations: Conversation[];
  activeId: string;
  open: boolean;
  isDesktop: boolean;
  busy: boolean;
  generatingConversationId: string | null;
  onClose: () => void;
  onSelect: (id: string) => void;
  onNewChat: () => void;
  onRename: (id: string, title: string) => void;
  onRequestDelete: (id: string) => void;
}

export function Sidebar({
  conversations,
  activeId,
  open,
  isDesktop,
  busy,
  generatingConversationId,
  onClose,
  onSelect,
  onNewChat,
  onRename,
  onRequestDelete,
}: SidebarProps) {
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [titleDraft, setTitleDraft] = useState("");
  const interactive = isDesktop || open;

  useBackHandler(onClose, !isDesktop && open);

  useEffect(() => {
    setRenamingId(null);
  }, [activeId]);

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
      {!isDesktop && open && (
        <button
          type="button"
          aria-label="关闭会话列表"
          onClick={onClose}
          className="fixed inset-0 z-30 bg-black/40 backdrop-blur-[1px] lg:hidden"
        />
      )}

      <aside
        aria-label="会话侧栏"
        aria-hidden={!interactive}
        inert={!interactive}
        className={clsx(
          "fixed inset-y-0 left-0 z-40 flex w-72 shrink-0 flex-col border-r border-line/80 bg-sidebar transition-transform duration-200 ease-out lg:static lg:z-auto lg:translate-x-0",
          open ? "translate-x-0" : "-translate-x-full",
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

        <div className="px-3 pb-2 pt-4">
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
        </div>

        <nav aria-label="会话历史" className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
          <div className="px-2.5 pb-2 pt-2 text-[11px] font-medium uppercase tracking-[0.13em] text-faint">
            会话
          </div>
          {conversations.length === 0 ? (
            <p className="px-2.5 py-3 text-xs leading-5 text-muted">
              还没有会话。点击“新对话”开始。
            </p>
          ) : (
            <ul className="space-y-1">
              {conversations.map((conversation) => {
                const active = conversation.id === activeId;
                const renaming = renamingId === conversation.id;
                const generating = generatingConversationId === conversation.id;
                return (
                  <li key={conversation.id} className="group relative">
                    {renaming ? (
                      <div className="flex items-center gap-1 rounded-xl border border-accent/50 bg-surface p-1 shadow-sm">
                        <label htmlFor={`rename-${conversation.id}`} className="sr-only">
                          会话名称
                        </label>
                        <input
                          id={`rename-${conversation.id}`}
                          // eslint-disable-next-line jsx-a11y/no-autofocus
                          autoFocus
                          value={titleDraft}
                          onChange={(event) => setTitleDraft(event.target.value)}
                          onKeyDown={(event) => handleRenameKeyDown(event, conversation.id)}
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
                          title={conversation.title}
                          className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2.5 pr-14 text-left text-sm text-ink outline-none focus-visible:ring-2 focus-visible:ring-accent"
                        >
                          {generating ? (
                            <span
                              className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-accent"
                              aria-hidden="true"
                            />
                          ) : null}
                          <span className="min-w-0 flex-1 truncate">
                            {conversation.title || "新对话"}
                          </span>
                        </button>
                        <div
                          className="absolute right-1.5 top-1/2 flex -translate-y-1/2 items-center gap-0.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
                        >
                          <button
                            type="button"
                            aria-label={`重命名会话：${conversation.title}`}
                            title="重命名"
                            onClick={() => beginRename(conversation)}
                            className="grid h-7 w-7 place-items-center rounded-lg text-faint transition hover:bg-black/5 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:hover:bg-white/10"
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            aria-label={`删除会话：${conversation.title}`}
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
          )}
        </nav>

        <div className="border-t border-line/70 px-4 py-3">
          <div className="flex items-center gap-2 text-[11px] leading-5 text-faint">
            <span
              className="h-1.5 w-1.5 rounded-full bg-emerald-500"
              aria-hidden="true"
            />
            会话仅保存在这个浏览器
          </div>
        </div>
      </aside>
    </>
  );
}
