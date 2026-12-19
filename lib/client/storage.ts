import { Capacitor, SystemBars, SystemBarsStyle } from "@capacitor/core";
import { setShellBackground, setShellDesktopMode } from "@/lib/client/shell";

import type {
  ApiChatMessage,
  ChatFile,
  ChatMessage,
  ChatTiming,
  Conversation,
  ConversationKind,
  PermissionPolicy,
  ReplyStyle,
  Role,
  Settings,
  Theme,
  ToolCallRecord,
  UpdateChannel,
} from "@/lib/types";

export const CHAT_STORAGE_KEY = "lume.chat.v1";
export const SETTINGS_STORAGE_KEY = "lume.settings.v1";
export const SESSION_STORAGE_KEY = "lume.session.v1";
export const THEME_STORAGE_KEY = "lume.theme.v1";

const ROLES: Role[] = ["user", "assistant"];
const THEMES: Theme[] = ["light", "dark", "system"];
const STATUSES = ["streaming", "done", "error", "stopped"] as const;

interface StoredChat {
  version: 1;
  conversations: Conversation[];
  activeId: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function newId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export function titleFromText(text: string): string {
  const cleaned = text
    .replace(/```[\s\S]*?```/g, "\n")
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(/^\s*(#{1,6}|[-*+]|\d+\.|>)\s+/g, "")
        .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
        .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
        .replace(/https?:\/\/\S+/gi, " ")
        .replace(/`([^`]*)`/g, "$1")
        .replace(/(\*\*|__|\*|_|~~)([^*_~\n]+)\1/g, "$2")
        .replace(/\s+/g, " ")
        .trim(),
    )
    .filter(Boolean);
  const value =
    cleaned.length > 0
      ? cleaned.slice(0, 3).join(" ")
      : text.trim().replace(/\s+/g, " ");
  if (!value) return "新对话";
  const characters = Array.from(value);
  return characters.length > 26 ? `${characters.slice(0, 26).join("")}…` : value;
}

export function createConversation(
  title = "新对话",
  kind: ConversationKind = "chat",
): Conversation {
  const now = Date.now();
  return {
    id: newId(),
    kind,
    title,
    createdAt: now,
    updatedAt: now,
    archived: false,
    pinned: false,
    tags: [],
    messages: [],
    turns: [],
  };
}

export function sanitizeMessage(value: unknown): ChatMessage | null {
  if (!isRecord(value)) return null;
  const role = value.role;
  if (typeof role !== "string" || !ROLES.includes(role as Role)) return null;
  const content = typeof value.content === "string" ? value.content : "";
  const reasoning = typeof value.reasoning === "string" ? value.reasoning : "";
  let status = typeof value.status === "string" ? value.status : "done";
  if (!STATUSES.includes(status as (typeof STATUSES)[number])) status = "done";
  // A tab closed mid-stream should not restore a permanently "generating"
  // message, so convert that transient state to a stopped one.
  if (status === "streaming") status = "stopped";
  const files = Array.isArray(value.files)
    ? value.files
        .filter((item): item is Record<string, unknown> => isRecord(item))
        .filter(
          (item) =>
            typeof item.id === "string" &&
            typeof item.url === "string" &&
            typeof item.name === "string" &&
            typeof item.mime === "string",
        )
        .map((item): ChatFile => ({
          id: item.id as string,
          url: item.url as string,
          name: item.name as string,
          mime: item.mime as string,
          bytes: typeof item.bytes === "number" ? item.bytes : 0,
          ...(typeof item.source === "string"
            ? { source: item.source as ChatFile["source"] }
            : {}),
          ...(typeof item.nativeId === "string" ? { nativeId: item.nativeId } : {}),
        }))
    : [];
  const attachments = Array.isArray(value.attachments)
    ? value.attachments
        .filter((item): item is Record<string, unknown> => isRecord(item))
        .filter(
          (item) =>
            typeof item.id === "string" &&
            typeof item.url === "string" &&
            typeof item.name === "string" &&
            typeof item.mime === "string",
        )
        .map((item): ChatFile => ({
          id: item.id as string,
          url: item.url as string,
          name: item.name as string,
          mime: item.mime as string,
          bytes: typeof item.bytes === "number" ? item.bytes : 0,
        }))
    : [];
  const toolCalls = Array.isArray(value.toolCalls)
    ? value.toolCalls
        .filter((item): item is Record<string, unknown> => isRecord(item))
        .filter(
          (item) =>
            typeof item.id === "string" &&
            typeof item.name === "string" &&
            typeof item.arguments === "string",
        )
        .map((item): ToolCallRecord => ({
          id: item.id as string,
          name: item.name as string,
          arguments: item.arguments as string,
          status: (typeof item.status === "string"
            ? item.status
            : "done") as ToolCallRecord["status"],
          ...(typeof item.summary === "string" ? { summary: item.summary } : {}),
          ...(typeof item.result === "string" ? { result: item.result } : {}),
          ...(typeof item.error === "string" ? { error: item.error } : {}),
          createdAt:
            typeof item.createdAt === "number" ? item.createdAt : Date.now(),
          ...(typeof item.finishedAt === "number"
            ? { finishedAt: item.finishedAt }
            : {}),
          ...(item.permission === "once" || item.permission === "turn"
            ? { permission: item.permission }
            : {}),
        }))
    : [];
  if (
    role === "assistant" &&
    !content.trim() &&
    files.length === 0 &&
    !reasoning.trim() &&
    toolCalls.length === 0 &&
    status !== "error"
  ) {
    return null;
  }
  if (role === "user" && !content.trim() && attachments.length === 0) return null;
  const createdAt =
    typeof value.createdAt === "number" && Number.isFinite(value.createdAt)
      ? value.createdAt
      : Date.now();
  let timing: ChatTiming | undefined;
  if (isRecord(value.timing)) {
    const total = value.timing.totalMs;
    if (typeof total === "number" && Number.isFinite(total)) {
      timing = {
        firstByteMs:
          typeof value.timing.firstByteMs === "number" &&
          Number.isFinite(value.timing.firstByteMs)
            ? value.timing.firstByteMs
            : null,
        firstDeltaMs:
          typeof value.timing.firstDeltaMs === "number" &&
          Number.isFinite(value.timing.firstDeltaMs)
            ? value.timing.firstDeltaMs
            : null,
        totalMs: total,
      };
    }
  }
  return {
    id: typeof value.id === "string" && value.id ? value.id : newId(),
    role: role as Role,
    content,
    ...(reasoning ? { reasoning } : {}),
    createdAt,
    status: status as ChatMessage["status"],
    error: typeof value.error === "string" ? value.error : undefined,
    ...(value.interrupted === true ? { interrupted: true } : {}),
    ...(value.interjected === true ? { interjected: true } : {}),
    ...(typeof value.skillId === "string" && value.skillId
      ? { skillId: value.skillId }
      : {}),
    ...(Array.isArray(value.skillIds)
      ? {
          skillIds: Array.from(
            new Set(
              value.skillIds.filter(
                (item): item is string => typeof item === "string" && item.trim().length > 0,
              ).map((item) => item.trim()),
            ),
          ).slice(0, 12),
        }
      : {}),
    ...(timing ? { timing } : {}),
    ...(files.length > 0 ? { files } : {}),
    ...(attachments.length > 0 ? { attachments } : {}),
    ...(toolCalls.length > 0 ? { toolCalls } : {}),
  };
}

function sanitizeConversation(value: unknown): Conversation | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== "string" || !value.id) return null;
  const now = Date.now();
  const title =
    typeof value.title === "string" && value.title.trim()
      ? value.title.trim().slice(0, 80)
      : "新对话";
  const messages = Array.isArray(value.messages)
    ? value.messages.map(sanitizeMessage).filter((item): item is ChatMessage => Boolean(item))
    : [];
  const createdAt =
    typeof value.createdAt === "number" && Number.isFinite(value.createdAt)
      ? value.createdAt
      : now;
  const updatedAt =
    typeof value.updatedAt === "number" && Number.isFinite(value.updatedAt)
      ? value.updatedAt
      : now;
  return {
    id: value.id,
    kind: "chat",
    title,
    createdAt,
    updatedAt,
    archived: value.archived === true,
    messages,
    turns: [],
  };
}

export function loadChatState(): { conversations: Conversation[]; activeId: string } {
  try {
    const raw = window.localStorage.getItem(CHAT_STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (isRecord(parsed) && Array.isArray(parsed.conversations)) {
      const conversations = parsed.conversations
        .map(sanitizeConversation)
        .filter((item): item is Conversation => Boolean(item));
      if (conversations.length > 0) {
        const activeId =
          typeof parsed.activeId === "string" &&
          conversations.some((conversation) => conversation.id === parsed.activeId)
            ? parsed.activeId
            : conversations[0].id;
  return { conversations, activeId };
      }
    }
  } catch {
    /* Corrupt local data is replaced by a fresh conversation. */
  }
  const conversation = createConversation();
  return { conversations: [conversation], activeId: conversation.id };
}

export function saveChatState(
  conversations: Conversation[],
  activeId: string,
): void {
  const payload: StoredChat = { version: 1, conversations, activeId };
  try {
    window.localStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    /* Quota errors or private mode should not break the chat. */
  }
}

export function loadSettings(): Settings {
  let settings: Settings = {
    providerId: "",
    model: "",
    reasoningEffort: "auto",
    systemPrompt: "",
    theme: "system",
    desktopMode: false,
  };
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (isRecord(parsed)) {
        if (typeof parsed.providerId === "string") settings.providerId = parsed.providerId;
        if (typeof parsed.model === "string") settings.model = parsed.model;
        if (
          parsed.reasoningEffort === "auto" ||
          parsed.reasoningEffort === "low" ||
          parsed.reasoningEffort === "medium" ||
          parsed.reasoningEffort === "high"
        ) {
          settings.reasoningEffort = parsed.reasoningEffort;
        }
        if (
          typeof parsed.contextWindowTokens === "number" &&
          Number.isFinite(parsed.contextWindowTokens)
        ) {
          settings.contextWindowTokens = Math.min(
            2000000,
            Math.max(4096, Math.round(parsed.contextWindowTokens)),
          );
        }
        if (typeof parsed.autoCompact === "boolean") {
          settings.autoCompact = parsed.autoCompact;
        }
        if (typeof parsed.chatRetries === "number" && Number.isFinite(parsed.chatRetries)) {
          settings.chatRetries = Math.min(3, Math.max(0, Math.round(parsed.chatRetries)));
        }
        if (typeof parsed.fallbackProviderId === "string") {
          settings.fallbackProviderId = parsed.fallbackProviderId.trim().slice(0, 120);
        }
        if (typeof parsed.fallbackModel === "string") {
          settings.fallbackModel = parsed.fallbackModel.trim().slice(0, 200);
        }
        if (
          typeof parsed.temperature === "number" &&
          Number.isFinite(parsed.temperature)
        ) {
          settings.temperature = Math.min(2, Math.max(0, parsed.temperature));
        }
        if (typeof parsed.systemPrompt === "string") settings.systemPrompt = parsed.systemPrompt;
        if (
          typeof parsed.chatIdleTimeoutSec === "number" &&
          Number.isFinite(parsed.chatIdleTimeoutSec)
        ) {
          settings.chatIdleTimeoutSec = Math.min(
            600,
            Math.max(15, Math.round(parsed.chatIdleTimeoutSec)),
          );
        }
        if (
          typeof parsed.imageTimeoutSec === "number" &&
          Number.isFinite(parsed.imageTimeoutSec)
        ) {
          settings.imageTimeoutSec = Math.min(
            1800,
            Math.max(30, Math.round(parsed.imageTimeoutSec)),
          );
        }
        if (typeof parsed.updateSource === "string") {
          settings.updateSource = parsed.updateSource.trim().slice(0, 500);
        }
        if (parsed.updateChannel === "stable" || parsed.updateChannel === "beta") {
          settings.updateChannel = parsed.updateChannel as UpdateChannel;
        }
        if (
          parsed.replyStyle === "default" ||
          parsed.replyStyle === "concise" ||
          parsed.replyStyle === "detailed" ||
          parsed.replyStyle === "friendly"
        ) {
          settings.replyStyle = parsed.replyStyle as ReplyStyle;
        }
        const isPolicy = (value: unknown): value is PermissionPolicy =>
          value === "ask" || value === "always" || value === "deny";
        if (isPolicy(parsed.fileReadPolicy)) settings.fileReadPolicy = parsed.fileReadPolicy;
        if (isPolicy(parsed.fileWritePolicy)) settings.fileWritePolicy = parsed.fileWritePolicy;
        if (parsed.mediaLibraryOrder === "newest" || parsed.mediaLibraryOrder === "oldest") {
          settings.mediaLibraryOrder = parsed.mediaLibraryOrder;
        }
        if (typeof parsed.theme === "string" && THEMES.includes(parsed.theme as Theme)) {
          settings.theme = parsed.theme as Theme;
        }
        if (typeof parsed.desktopMode === "boolean") settings.desktopMode = parsed.desktopMode;
      }
    }
    const storedTheme = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (storedTheme && THEMES.includes(storedTheme as Theme)) {
      settings.theme = storedTheme as Theme;
    }
  } catch {
    /* Use defaults. */
  }
  return settings;
}

/** Validate an imported/stored settings object (backup restore etc.). */
export function sanitizeSettings(value: unknown): Settings {
  const settings: Settings = {
    providerId: "",
    model: "",
    reasoningEffort: "auto",
    systemPrompt: "",
    theme: "system",
    desktopMode: false,
  };
  if (!isRecord(value)) return settings;
  if (typeof value.providerId === "string") settings.providerId = value.providerId.trim().slice(0, 120);
  if (typeof value.model === "string") settings.model = value.model.trim().slice(0, 200);
  if (
    value.reasoningEffort === "auto" ||
    value.reasoningEffort === "low" ||
    value.reasoningEffort === "medium" ||
    value.reasoningEffort === "high"
  ) {
    settings.reasoningEffort = value.reasoningEffort;
  }
  if (
    typeof value.contextWindowTokens === "number" &&
    Number.isFinite(value.contextWindowTokens)
  ) {
    settings.contextWindowTokens = Math.min(
      2000000,
      Math.max(4096, Math.round(value.contextWindowTokens)),
    );
  }
  if (typeof value.autoCompact === "boolean") settings.autoCompact = value.autoCompact;
  if (typeof value.chatRetries === "number" && Number.isFinite(value.chatRetries)) {
    settings.chatRetries = Math.min(3, Math.max(0, Math.round(value.chatRetries)));
  }
  if (typeof value.fallbackProviderId === "string") {
    settings.fallbackProviderId = value.fallbackProviderId.trim().slice(0, 120);
  }
  if (typeof value.fallbackModel === "string") {
    settings.fallbackModel = value.fallbackModel.trim().slice(0, 200);
  }
  if (typeof value.temperature === "number" && Number.isFinite(value.temperature)) {
    settings.temperature = Math.min(2, Math.max(0, value.temperature));
  }
  if (typeof value.chatIdleTimeoutSec === "number" && Number.isFinite(value.chatIdleTimeoutSec)) {
    settings.chatIdleTimeoutSec = Math.min(600, Math.max(15, Math.round(value.chatIdleTimeoutSec)));
  }
  if (typeof value.imageTimeoutSec === "number" && Number.isFinite(value.imageTimeoutSec)) {
    settings.imageTimeoutSec = Math.min(1800, Math.max(30, Math.round(value.imageTimeoutSec)));
  }
  if (typeof value.updateSource === "string") {
    settings.updateSource = value.updateSource.trim().slice(0, 500);
  }
  if (value.updateChannel === "stable" || value.updateChannel === "beta") {
    settings.updateChannel = value.updateChannel;
  }
  if (
    value.replyStyle === "default" ||
    value.replyStyle === "concise" ||
    value.replyStyle === "detailed" ||
    value.replyStyle === "friendly"
  ) {
    settings.replyStyle = value.replyStyle;
  }
  const isPolicy = (item: unknown): item is PermissionPolicy =>
    item === "ask" || item === "always" || item === "deny";
  if (isPolicy(value.fileReadPolicy)) settings.fileReadPolicy = value.fileReadPolicy;
  if (isPolicy(value.fileWritePolicy)) settings.fileWritePolicy = value.fileWritePolicy;
  if (value.mediaLibraryOrder === "newest" || value.mediaLibraryOrder === "oldest") {
    settings.mediaLibraryOrder = value.mediaLibraryOrder;
  }
  if (typeof value.systemPrompt === "string") settings.systemPrompt = value.systemPrompt;
  if (typeof value.theme === "string" && THEMES.includes(value.theme as Theme)) {
    settings.theme = value.theme as Theme;
  }
  if (typeof value.desktopMode === "boolean") settings.desktopMode = value.desktopMode;
  return settings;
}

export function saveSettings(settings: Settings): void {
  try {
    window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    window.localStorage.setItem(THEME_STORAGE_KEY, settings.theme);
  } catch {
    /* Storage can be unavailable in private mode. */
  }
}

export function getOrCreateSessionId(): string {
  try {
    const existing = window.localStorage.getItem(SESSION_STORAGE_KEY);
    if (existing && /^[A-Za-z0-9._:-]{8,128}$/.test(existing)) return existing;
    const created = newId();
    window.localStorage.setItem(SESSION_STORAGE_KEY, created);
    return created;
  } catch {
    return newId();
  }
}

export function toApiMessages(messages: ChatMessage[]): ApiChatMessage[] {
  const out: ApiChatMessage[] = [];
  for (const message of messages) {
    if (
      !message.content.trim() &&
      !message.files?.length &&
      !message.attachments?.length &&
      !message.toolCalls?.length
    ) {
      continue;
    }
    if (message.role === "assistant" && message.status === "error") continue;
    if (message.role === "assistant" && message.status === "streaming") continue;
    if (message.role === "assistant") {
      const fileNote = message.files?.length
        ? `\n\n[已生成文件：${message.files.map((file) => file.name).join("、")}]`
        : "";
      const content =
        message.content.trim() ||
        (message.attachments?.length ? "（请查看用户上传的附件）" : "");
      const calls = message.toolCalls ?? [];
      out.push({
        role: "assistant",
        content: `${content}${fileNote}`.trim(),
        ...(calls.length
          ? {
              toolCalls: calls.map((call) => ({
                id: call.id,
                name: call.name,
                arguments: call.arguments,
              })),
            }
          : {}),
      });
      for (const call of calls) {
        const result =
          call.result ?? call.error ?? "";
        if (!result && call.status !== "done") continue;
        out.push({
          role: "tool",
          content: result || "(无输出)",
          toolCallId: call.id,
          name: call.name,
        });
      }
      continue;
    }
    out.push({
      role: "user",
      content: (message.content.trim() ||
        (message.attachments?.length ? "（请查看用户上传的附件）" : "")).trim(),
      ...(message.attachments?.length
          ? {
              attachments: message.attachments.map((file) => ({
                id: file.id,
                name: file.name,
              })),
            }
          : {}),
    });
  }
  return out;
}

export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* Try the legacy fallback below. */
  }
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const copied = document.execCommand("copy");
    document.body.removeChild(textarea);
    return copied;
  } catch {
    return false;
  }
}

export function isTheme(value: string | null): value is Theme {
  return Boolean(value && THEMES.includes(value as Theme));
}

export function applyTheme(theme: Theme): void {
  const prefersDark =
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-color-scheme: dark)").matches;
  const dark = theme === "dark" || (theme === "system" && prefersDark);
  document.documentElement.classList.toggle("dark", dark);
  document.documentElement.style.colorScheme = dark ? "dark" : "light";
  if (Capacitor.isNativePlatform()) {
    void (async () => {
      try {
        await SystemBars.setStyle({
          style: dark ? SystemBarsStyle.Dark : SystemBarsStyle.Light,
        });
      } catch {
        // Shell is unavailable (e.g. running in a browser); ignore.
      }
      try {
        await setShellBackground(dark);
      } catch {
        // Older shells without LumeShell fall back to the native theme color.
      }
    })();
  }
}

/**
 * The app has no browser toolbar, so it offers its own "desktop site"
 * switch. Changing the viewport width makes responsive CSS render the wide
 * layout and lets the user fit (and pinch-zoom) the whole desktop view.
 */
export function applyViewportMode(desktopMode: boolean): void {
  const viewport = document.querySelector('meta[name="viewport"]');
  if (viewport) {
    viewport.setAttribute(
      "content",
      desktopMode
        ? "width=1024"
        : "width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no",
    );
  }
  document.documentElement.dataset.viewMode = desktopMode ? "desktop" : "mobile";
  void setShellDesktopMode(desktopMode);
}
