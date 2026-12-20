"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type UIEvent,
} from "react";
import {
  AlertTriangle,
  ArrowDown,
  Check,
  ChevronDown,
  LoaderCircle,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import { Capacitor } from "@capacitor/core";

import { Composer } from "@/components/Composer";
import { BeginnerGuidePage } from "@/components/BeginnerGuidePage";
import { EmptyState } from "@/components/EmptyState";
import { FileCenterPage } from "@/components/FileCenterPage";
import { LogoMark } from "@/components/Logo";
import { MediaStudio } from "@/components/MediaStudio";
import { MessageList } from "@/components/MessageList";
import { ModeTabs } from "@/components/ModeTabs";
import { Modal } from "@/components/Modal";
import { ModelSelect } from "@/components/ModelSelect";
import Onboarding from "@/components/Onboarding";
import { PluginsPage } from "@/components/PluginsPage";
import { Select } from "@/components/Select";
import { SettingsPage, type SettingsGroup } from "@/components/SettingsPage";
import { Sidebar } from "@/components/Sidebar";
import { SkillsPage } from "@/components/SkillsPage";
import { TopBar } from "@/components/TopBar";
import { WhatsNewModal } from "@/components/WhatsNewModal";
import { APP_VERSION } from "@/lib/client/app-info";
import { streamChat } from "@/lib/client/chat";
import { CLIENT_CONFIG } from "@/lib/client/config";
import {
  installDiagnosticListeners,
  logDiagnostic,
  logDiagnosticError,
} from "@/lib/client/diagnostics";
import { registerEphemeralAttachment, unregisterEphemeralAttachment } from "@/lib/client/attachments";
import {
  createConversationOfKind,
  type ActiveByKind,
} from "@/lib/client/conversations";
import {
  flushConversationsPersisted,
  loadConversationsPersisted,
  saveConversationsPersisted,
} from "@/lib/client/conversation-store";
import {
  buildBackup,
  parseBackup,
  pickBackupFile,
  saveBackupFile,
} from "@/lib/client/backup";
import {
  COMPACT_KEEP_MESSAGES,
  COMPACT_MIN_MESSAGES,
  COMPACT_TRIGGER_RATIO,
  buildCompactionTranscript,
  computeContextUsage,
  estimateConversationTokens,
  formatTokenCount,
  normalizeContextWindow,
  trimHistoryForWindow,
} from "@/lib/client/context";
import {
  LumeFiles,
  cleanupNativeMedia,
  deleteNativeFile,
  toChatAttachment,
} from "@/lib/client/files";
import {
  buildFileLibrary,
  loadFileLibrary,
  removeFileLibraryItem,
  saveFileLibrary,
  type FileLibraryItem,
} from "@/lib/client/file-library";
import { consumeLaunchAction, getSystemGestureInsets } from "@/lib/client/shell";
import { logAudit } from "@/lib/client/audit";
import { loadMediaLibrary, saveMediaLibrary } from "@/lib/client/media-library";
import { getMediaModelsResponse } from "@/lib/client/media-models";
import {
  hasCompletedOnboarding,
  resetOnboarding,
  saveOnboardingCompleted,
} from "@/lib/client/onboarding";
import { buildSystemPrompt } from "@/lib/client/presets";
import {
  hasPendingBeginnerGuide,
  hasSeenBeginnerGuide,
  markBeginnerGuidePending,
  saveBeginnerGuideSeen,
} from "@/lib/client/beginner-guide";
import {
  loadLastSeenVersion,
  resolveWhatsNew,
  saveLastSeenVersion,
  type ReleaseHighlight,
} from "@/lib/client/whats-new";
import { getModelsResponse } from "@/lib/client/providers";
import {
  loadSkills,
  normalizeSkillKeywords,
  parseSkillDraft,
  resolveSkillsForMessage,
  saveSkills,
  validateSkillDraft,
  type SkillDraft,
} from "@/lib/client/skills";
import {
  checkAuthorizedDirectories,
  findAuthorizedDirectory,
  loadAuthorizedDirectories,
  pickAuthorizedDirectory,
  removeAuthorizedDirectory,
  saveAuthorizedDirectories,
} from "@/lib/client/directories";
import {
  executeToolCall,
  type SaveSkillInput,
  type SaveSkillResult,
} from "@/lib/client/tool-executor";
import {
  buildFallbackToolInstruction,
  buildToolSystemPrompt,
  describeToolCall,
  extractFallbackToolCalls,
  getToolDefinitions,
  getToolPermissionNeeds,
  parseToolArguments,
  type ToolPermissionNeed,
} from "@/lib/client/tools";
import {
  checkForUpdate,
  isNewerVersion,
  loadUpdateInfo,
  saveUpdateInfo,
  type UpdateInfo,
} from "@/lib/client/update";
import { useMediaQuery } from "@/lib/client/use-media-query";
import {
  useHorizontalSwipe,
  ZERO_GESTURE_INSETS,
  type GestureInsets,
} from "@/lib/client/use-swipe-gesture";
import { findSelectedModel, firstSelection } from "@/lib/model-selection";
import {
  modelSupportsReasoning,
  resolveModelCapabilities,
} from "@/lib/client/model-capabilities";
import {
  isReasoningEffort,
  REASONING_EFFORT_OPTIONS,
} from "@/lib/reasoning";
import {
  applyTheme,
  applyViewportMode,
  getOrCreateSessionId,
  loadSettings,
  newId,
  saveSettings,
  titleFromText,
  toApiMessages,
} from "@/lib/client/storage";
import type {
  AppMode,
  ApiChatMessage,
  ApiError,
  AuthorizedDirectory,
  ChatFile,
  ChatMessage,
  Conversation,
  MediaFile,
  MediaLibraryItem,
  MediaTurn,
  MediaModelsResponse,
  ModelsResponse,
  Settings,
  Skill,
  ToolCallRecord,
} from "@/lib/types";

interface GenerationState {
  conversationId: string;
  messageId: string;
}

type OverlayPage = "settings" | "plugins" | "skills" | "files" | "guide";

interface PageLayer {
  id: number;
  page: OverlayPage;
  settingsGroup?: SettingsGroup;
}

const MODE_ORDER: AppMode[] = ["chat", "image", "video"];

interface ToolPermissionRequest {
  conversationId: string;
  messageId: string;
  callId: string;
  toolName: string;
  arguments: string;
  needs: ToolPermissionNeed[];
}

interface SkillSaveRequest {
  conversationId: string;
  messageId: string;
  callId: string | null;
  resolve?: (result: SaveSkillResult) => void;
}

const MAX_TOOL_STEPS = 8;

const SKILL_DISTILL_PROMPT = [
  "你是 Lume 的技能整理助手。用户提供了一段助手回复，请从中提炼出一个以后可以复用的『技能』。",
  "只输出一个 JSON 对象，不要输出 Markdown 代码块或多余解释，字段如下：",
  '{"name":"技能名称（简短，不含斜杠和空格，最多40字）","description":"一句话用途说明，最多200字","keywords":["触发关键词1","触发关键词2"],"prompt":"以后遇到这类任务时应遵循的可复用指令，不要包含本次对话的具体内容或结果"}',
  "要求：prompt 用清晰、通用的步骤或规则表述，保留方法、格式、约束与注意事项；keywords 给 2–8 个用户在相关任务中可能提到的短词。",
].join("\n");

function isToolProtocolError(error: string | undefined, status?: number): boolean {
  if (status && [400, 404, 405, 422].includes(status)) return true;
  if (!error) return false;
  return (
    /(^|\D)(400|404|405|422)(\D|$)/.test(error) ||
    /tool/i.test(error) && /(不支持|not support|unsupported|unknown)/i.test(error)
  );
}

export default function ChatApp() {
  const [hydrated, setHydrated] = useState(false);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeByKind, setActiveByKind] = useState<ActiveByKind>({
    chat: "",
    image: "",
    video: "",
  });
  const [settings, setSettings] = useState<Settings>({
      providerId: "",
      model: "",
      reasoningEffort: "auto",
      systemPrompt: "",
    theme: "system",
    desktopMode: false,
  });
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [modelsInfo, setModelsInfo] = useState<ModelsResponse | null>(null);
  const [modelsLoading, setModelsLoading] = useState(true);
  const [modelsError, setModelsError] = useState("");
  const [mediaInfo, setMediaInfo] = useState<MediaModelsResponse | null>(null);
  const [mediaLoading, setMediaLoading] = useState(true);
  const [mediaError, setMediaError] = useState("");
  const [mediaBusy, setMediaBusy] = useState(false);
  const [mode, setMode] = useState<AppMode>("chat");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [pendingAttachments, setPendingAttachments] = useState<Record<string, ChatFile[]>>({});
  const [uploadingAttachments, setUploadingAttachments] = useState<Record<string, number>>({});
  const [attachmentErrors, setAttachmentErrors] = useState<Record<string, string>>({});
  const [generating, setGenerating] = useState<GenerationState | null>(null);
  const [nearBottom, setNearBottom] = useState(true);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [pageStack, setPageStack] = useState<PageLayer[]>([]);
  const page = pageStack[pageStack.length - 1]?.page ?? null;
  const [mediaLibrary, setMediaLibrary] = useState<MediaLibraryItem[]>([]);
  const [fileLibrary, setFileLibrary] = useState<FileLibraryItem[]>([]);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [liveStatus, setLiveStatus] = useState("");
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
  const [viewportSwitching, setViewportSwitching] = useState(false);
  const [gestureInsets, setGestureInsets] =
    useState<GestureInsets>(ZERO_GESTURE_INSETS);
  const [pageEntry, setPageEntry] = useState<
    "from-right" | "from-left" | null
  >(null);
  const [directories, setDirectories] = useState<AuthorizedDirectory[]>([]);
  const [permissionRequest, setPermissionRequest] =
    useState<ToolPermissionRequest | null>(null);
  const [permissionDraft, setPermissionDraft] = useState("");
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [showBeginnerGuide, setShowBeginnerGuide] = useState(false);
  const firstRunOnboardingRef = useRef(false);
  const [whatsNewNotes, setWhatsNewNotes] = useState<ReleaseHighlight[]>([]);
  const [compacting, setCompacting] = useState(false);
  const [historyTruncated, setHistoryTruncated] = useState(false);
  const [skillPickerOpen, setSkillPickerOpen] = useState(false);
  const [summarizingSkillId, setSummarizingSkillId] = useState<string | null>(null);
  const [skillSaveRequest, setSkillSaveRequest] = useState<SkillSaveRequest | null>(null);
  const [skillDraft, setSkillDraft] = useState<SkillDraft>({
    name: "",
    description: "",
    prompt: "",
    keywords: [],
  });
  const [skillDraftKeywords, setSkillDraftKeywords] = useState("");
  const [skillSaveError, setSkillSaveError] = useState("");
  const [skillNotice, setSkillNotice] = useState("");

  const isDesktop = useMediaQuery("(min-width: 1024px)");
  const abortRef = useRef<AbortController | null>(null);
  const permissionResolverRef = useRef<((decision: "once" | "turn" | "deny") => void) | null>(null);
  const skillSaveResolverRef = useRef<((result: SaveSkillResult) => void) | null>(null);
  const skillNoticeTimerRef = useRef<number | null>(null);
  const pageSeqRef = useRef(0);
  const turnAllowedRef = useRef<Set<string>>(new Set());
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const pageMotionRef = useRef<HTMLDivElement>(null);
  const sidebarAsideRef = useRef<HTMLElement>(null);
  const sidebarOverlayRef = useRef<HTMLButtonElement>(null);
  const modeIndicatorRef = useRef<HTMLDivElement>(null);
  const launchHandledRef = useRef(false);
  const swipeTimerRef = useRef<number | null>(null);
  const modeEntryTimerRef = useRef<number | null>(null);
  const gestureDragRef = useRef<{
    kind: "drawer" | "page";
    direction: "left" | "right";
    width: number;
  } | null>(null);
  const nearBottomRef = useRef(true);
  const chatSnapshotRef = useRef<{
    conversations: Conversation[];
    activeByKind: ActiveByKind;
  }>({
    conversations: [],
    activeByKind: { chat: "", image: "", video: "" },
  });

  const sortedConversations = useMemo(
    () =>
      conversations
        .filter((conversation) => !conversation.archived)
        .sort((a, b) => b.updatedAt - a.updatedAt),
    [conversations],
  );
  const activeId = activeByKind[mode] ?? "";
  const activeConversation = useMemo(
    () => conversations.find((conversation) => conversation.id === activeId) ?? null,
    [conversations, activeId],
  );
  const activeMessages = activeConversation?.messages ?? [];
  const hasMessagesRef = useRef(false);
  hasMessagesRef.current = activeMessages.length > 0;
  const activeTurns = activeConversation?.turns ?? [];
  const activeDraft = drafts[activeId] ?? "";
  const activeAttachments = pendingAttachments[activeId] ?? [];
  const activeAttachmentUploads = uploadingAttachments[activeId] ?? 0;
  const activeAttachmentError = attachmentErrors[activeId] ?? "";
  const busy = generating !== null;
  const activeGenerating = generating?.conversationId === activeId;
  const updateAvailable =
    updateInfo &&
    (updateInfo.channel ?? "stable") === (settings.updateChannel ?? "stable")
      ? isNewerVersion(updateInfo.version, APP_VERSION)
      : false;
  const viewportLocked =
    busy || mediaBusy || activeAttachmentUploads > 0 || viewportSwitching;
  const selectedModel = modelsInfo
    ? findSelectedModel(modelsInfo.providers, settings.providerId, settings.model)
    : null;
  const canChat = Boolean(
    sessionId && modelsInfo?.configured && selectedModel && !modelsLoading,
  );
  const reasoningEffort = settings.reasoningEffort ?? "auto";
  const contextWindowTokens = normalizeContextWindow(settings.contextWindowTokens);
  const activeContextTokens = useMemo(
    () => (activeConversation ? estimateConversationTokens(activeConversation) : 0),
    [activeConversation],
  );
  const contextUsage = computeContextUsage(activeContextTokens, contextWindowTokens);
  const reasoningSupported = selectedModel
    ? modelSupportsReasoning(
        selectedModel.model,
        selectedModel.modelLabel,
        selectedModel.capabilities,
      )
    : false;
  const enabledSkills = useMemo(() => skills.filter((skill) => skill.enabled), [skills]);
  const activeSkillIds = activeConversation?.skillIds ?? [];
  const activeSelectedSkills = useMemo(
    () => resolveSkillsForMessage("", skills, activeSkillIds).skills,
    [skills, activeConversation?.skillIds],
  );

  const showSkillNotice = useCallback((message: string) => {
    setSkillNotice(message);
    if (skillNoticeTimerRef.current !== null) {
      window.clearTimeout(skillNoticeTimerRef.current);
    }
    skillNoticeTimerRef.current = window.setTimeout(() => setSkillNotice(""), 4500);
  }, []);

  useEffect(
    () => () => {
      if (skillNoticeTimerRef.current !== null) {
        window.clearTimeout(skillNoticeTimerRef.current);
      }
    },
    [],
  );

  // --- local persistence ---------------------------------------------------
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const chat = await loadConversationsPersisted();
      if (cancelled) return;
      const stored = loadSettings();
      const storedSkills = loadSkills();
      const library = loadMediaLibrary(chat.conversations);
      const storedFiles = loadFileLibrary();
      setConversations(chat.conversations);
      setActiveByKind(chat.activeByKind);
      chatSnapshotRef.current = {
        conversations: chat.conversations,
        activeByKind: chat.activeByKind,
      };
      setSkills(storedSkills);
      setMediaLibrary(library.items);
      setFileLibrary(buildFileLibrary(chat.conversations, library.items, storedFiles));
      setDirectories(loadAuthorizedDirectories());
      setSettings(stored);
      setSessionId(getOrCreateSessionId());
      applyTheme(stored.theme);
      applyViewportMode(stored.desktopMode);
      try {
        const storedMode = window.localStorage.getItem("lume.mode.v1");
        if (storedMode === "chat" || storedMode === "image" || storedMode === "video") {
          setMode(storedMode);
        }
      } catch {
        /* Keep the default chat mode. */
      }
      const onboardingCompleted = hasCompletedOnboarding();
      setShowOnboarding(!onboardingCompleted);
      firstRunOnboardingRef.current = !onboardingCompleted;
      setShowBeginnerGuide(
        onboardingCompleted &&
          hasPendingBeginnerGuide() &&
          !hasSeenBeginnerGuide(),
      );
      const notes = resolveWhatsNew(
        loadLastSeenVersion(),
        onboardingCompleted,
        APP_VERSION,
      );
      if (notes.length > 0) {
        setWhatsNewNotes(notes);
      } else if (onboardingCompleted) {
        saveLastSeenVersion(APP_VERSION);
      }
      setHydrated(true);
      logDiagnostic(
        "info",
        "storage",
        chat.migratedFromLocalStorage
          ? "Conversation storage ready (localStorage → IndexedDB)."
          : `Conversation storage ready (${chat.source}).`,
      );
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    function refreshInsets() {
      void getSystemGestureInsets().then((insets) => {
        if (!cancelled) {
          setGestureInsets((previous) =>
            previous.left === insets.left &&
            previous.right === insets.right &&
            previous.top === insets.top &&
            previous.bottom === insets.bottom
              ? previous
              : insets,
          );
        }
      });
    }
    refreshInsets();
    // The window insets may become available only after the first layout.
    const timer = window.setTimeout(refreshInsets, 400);
    window.addEventListener("resize", refreshInsets);
    window.addEventListener("orientationchange", refreshInsets);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      window.removeEventListener("resize", refreshInsets);
      window.removeEventListener("orientationchange", refreshInsets);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (swipeTimerRef.current !== null) {
        window.clearTimeout(swipeTimerRef.current);
      }
      if (modeEntryTimerRef.current !== null) {
        window.clearTimeout(modeEntryTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem("lume.mode.v1", mode);
    } catch {
      /* Navigation mode persistence is optional. */
    }
  }, [hydrated, mode]);

  useEffect(() => {
    if (!hydrated) return;
    applyTheme(settings.theme);
    if (settings.theme !== "system") return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const handleChange = () => applyTheme("system");
    media.addEventListener("change", handleChange);
    return () => media.removeEventListener("change", handleChange);
  }, [settings.theme, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    applyViewportMode(settings.desktopMode);
  }, [settings.desktopMode, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    const scale = Math.max(0.8, Math.min(1.5, settings.fontScale ?? 1));
    document.documentElement.style.fontSize = `${Math.round(scale * 100)}%`;
    return () => {
      document.documentElement.style.fontSize = "";
    };
  }, [settings.fontScale, hydrated]);

  useEffect(() => {
    if (!hydrated || launchHandledRef.current) return;
    launchHandledRef.current = true;
    let cancelled = false;
    void consumeLaunchAction()
      .then((action) => {
        if (cancelled || !action || action.type === "none") return;
        if (action.type === "share") {
          const text = (action.text ?? "").trim();
          if (!text) return;
          const activeChat = conversations.find(
            (conversation) =>
              conversation.id === activeByKind.chat && !conversation.archived,
          );
          let targetId = activeChat?.id;
          if (!targetId) {
            const fresh = createConversationOfKind("chat");
            targetId = fresh.id;
            setConversations((previous) => [fresh, ...previous]);
            setActiveByKind((previous) => ({ ...previous, chat: fresh.id }));
          }
          if (mode !== "chat") setMode("chat");
          setDrafts((previous) => ({
            ...previous,
            [targetId!]: previous[targetId!]?.trim()
              ? `${previous[targetId!]}\n${text}`.slice(0, 8000)
              : text.slice(0, 8000),
          }));
          setSidebarOpen(false);
          logAudit("settings", "接收系统分享文本", "info", `${text.length} 字`);
          window.setTimeout(
            () => document.getElementById("lume-composer")?.focus(),
            60,
          );
          return;
        }
        if (action.type === "files") {
          pushPage("files");
        } else if (action.type === "settings") {
          openSettings("appearance");
        } else if (action.type === "new_chat") {
          const activeChat = conversations.find(
            (conversation) =>
              conversation.id === activeByKind.chat && !conversation.archived,
          );
          if (!activeChat || activeChat.messages.length > 0) {
            const fresh = createConversationOfKind("chat");
            setConversations((previous) => [fresh, ...previous]);
            setActiveByKind((previous) => ({ ...previous, chat: fresh.id }));
          }
          setMode("chat");
          setSidebarOpen(false);
          window.setTimeout(
            () => document.getElementById("lume-composer")?.focus(),
            60,
          );
        }
        logAudit("settings", "处理启动动作", "info", action.type);
      })
      .catch((error: unknown) => logDiagnosticError("launch", error));
    return () => {
      cancelled = true;
    };
    // Run once after persisted state is hydrated.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    function handleLaunchEvent() {
      void consumeLaunchAction()
        .then((action) => {
          if (!action || action.type === "none") return;
          if (action.type === "share") {
            const text = (action.text ?? "").trim();
            if (!text) return;
            const activeChat = conversations.find(
              (conversation) =>
                conversation.id === activeByKind.chat && !conversation.archived,
            );
            let targetId = activeChat?.id;
            if (!targetId) {
              const fresh = createConversationOfKind("chat");
              targetId = fresh.id;
              setConversations((previous) => [fresh, ...previous]);
              setActiveByKind((previous) => ({ ...previous, chat: fresh.id }));
            }
            if (mode !== "chat") setMode("chat");
            setDrafts((previous) => ({
              ...previous,
              [targetId!]: previous[targetId!]?.trim()
                ? `${previous[targetId!]}\n${text}`.slice(0, 8000)
                : text.slice(0, 8000),
            }));
            setSidebarOpen(false);
            window.setTimeout(
              () => document.getElementById("lume-composer")?.focus(),
              60,
            );
            return;
          }
          if (action.type === "files") {
            pushPage("files");
          } else if (action.type === "settings") {
            openSettings("appearance");
          } else if (action.type === "new_chat") {
            const activeChat = conversations.find(
              (conversation) =>
                conversation.id === activeByKind.chat && !conversation.archived,
            );
            if (!activeChat || activeChat.messages.length > 0) {
              const fresh = createConversationOfKind("chat");
              setConversations((previous) => [fresh, ...previous]);
              setActiveByKind((previous) => ({ ...previous, chat: fresh.id }));
            }
            setMode("chat");
            setSidebarOpen(false);
            window.setTimeout(
              () => document.getElementById("lume-composer")?.focus(),
              60,
            );
          }
          logAudit("settings", "处理启动动作", "info", action.type);
        })
        .catch((error: unknown) => logDiagnosticError("launch", error));
    }
    window.addEventListener("lume-launch-action", handleLaunchEvent);
    return () => window.removeEventListener("lume-launch-action", handleLaunchEvent);
  }, [hydrated, conversations, activeByKind, mode]);

  useEffect(() => {
    if (!hydrated) return;
    let cancelled = false;
    const saved = loadUpdateInfo();
    if (saved) setUpdateInfo(saved);
    void (async () => {
      const result = await checkForUpdate(
        settings.updateSource,
        settings.updateChannel ?? "stable",
      );
      if (cancelled || !result.info) return;
      setUpdateInfo(result.info);
      saveUpdateInfo(result.info);
    })();
    return () => {
      cancelled = true;
    };
    // Only run the automatic check once settings are hydrated. Manual checks
    // happen from the About tab and do not depend on this effect re-running.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    saveSettings(settings);
  }, [settings, hydrated]);

  useEffect(() => {
    chatSnapshotRef.current = { conversations, activeByKind };
  }, [conversations, activeByKind]);

  useEffect(() => {
    if (!hydrated) return;
    const timer = window.setTimeout(() => {
      void saveConversationsPersisted(
        chatSnapshotRef.current.conversations,
        chatSnapshotRef.current.activeByKind,
      );
    }, 250);
    return () => window.clearTimeout(timer);
  }, [conversations, activeByKind, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    const flush = () => {
      flushConversationsPersisted(
        chatSnapshotRef.current.conversations,
        chatSnapshotRef.current.activeByKind,
      );
    };
    window.addEventListener("pagehide", flush);
    window.addEventListener("beforeunload", flush);
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("beforeunload", flush);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    saveMediaLibrary(mediaLibrary);
  }, [mediaLibrary, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    setFileLibrary((previous) =>
      buildFileLibrary(conversations, mediaLibrary, previous),
    );
  }, [conversations, mediaLibrary, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    saveFileLibrary(fileLibrary);
  }, [fileLibrary, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    saveSkills(skills);
  }, [skills, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    saveAuthorizedDirectories(directories);
  }, [directories, hydrated]);

  // --- models / server config --------------------------------------------
  const refreshModels = useCallback(async () => {
    setModelsLoading(true);
    setModelsError("");
    try {
      setModelsInfo(getModelsResponse());
    } catch (error) {
      const message = error instanceof Error ? error.message : "无法读取模型列表。";
      logDiagnosticError("models", error);
      setModelsError(message);
    } finally {
      setModelsLoading(false);
    }
  }, []);

  const refreshMediaModels = useCallback(async () => {
    setMediaLoading(true);
    setMediaError("");
    try {
      setMediaInfo(getMediaModelsResponse());
    } catch (error) {
      const message = error instanceof Error ? error.message : "无法读取媒体模型列表。";
      logDiagnosticError("media-models", error);
      setMediaError(message);
    } finally {
      setMediaLoading(false);
    }
  }, []);

  useEffect(() => {
    if (hydrated) void refreshModels();
  }, [hydrated, refreshModels]);

  useEffect(() => installDiagnosticListeners(), []);

  useEffect(() => {
    if (hydrated) void refreshMediaModels();
  }, [hydrated, refreshMediaModels]);

  useEffect(() => {
    if (!modelsInfo) return;
    setSettings((previous) => {
      if (
        findSelectedModel(
          modelsInfo.providers,
          previous.providerId,
          previous.model,
        )
      ) {
        return previous;
      }
      const fallback = modelsInfo.defaultSelection ?? firstSelection(modelsInfo.providers);
      if (!fallback) {
        return previous.providerId || previous.model
          ? { ...previous, providerId: "", model: "" }
          : previous;
      }
      return {
        ...previous,
        providerId: fallback.providerId,
        model: fallback.model,
      };
    });
  }, [modelsInfo]);

  // --- scrolling -----------------------------------------------------------
  useEffect(() => {
    if (activeId) {
      nearBottomRef.current = true;
      setNearBottom(true);
      const element = scrollRef.current;
      if (element) element.scrollTop = 0;
    }
  }, [activeId]);

  useEffect(() => {
    if (!nearBottomRef.current) return;
    const element = scrollRef.current;
    if (!element || !hasMessagesRef.current) return;
    element.scrollTop = element.scrollHeight;
  }, [activeMessages, activeId]);

  // Messages grow as text streams in, and images/fonts can settle after the
  // initial paint. Follow the content height while the user is at the bottom
  // so a reply is never left cut off below the viewport.
  useEffect(() => {
    if (!hydrated || mode !== "chat") return;
    const element = scrollRef.current;
    const content = contentRef.current;
    if (!element || !content) return;
    const stick = () => {
      if (!nearBottomRef.current) return;
      if (!hasMessagesRef.current) return;
      element.scrollTop = element.scrollHeight;
    };
    stick();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(stick);
    observer.observe(content);
    observer.observe(element);
    return () => observer.disconnect();
  }, [hydrated, mode]);

  function handleScroll(event: UIEvent<HTMLDivElement>) {
    const element = event.currentTarget;
    const atBottom =
      element.scrollHeight - element.scrollTop - element.clientHeight < 96;
    nearBottomRef.current = atBottom;
    setNearBottom(atBottom);
  }

  function scrollToBottom() {
    const element = scrollRef.current;
    nearBottomRef.current = true;
    if (element) element.scrollTo({ top: element.scrollHeight, behavior: "smooth" });
    setNearBottom(true);
  }

  // --- message updates -----------------------------------------------------
  const patchMessage = useCallback(
    (
      conversationId: string,
      messageId: string,
      update: (message: ChatMessage) => ChatMessage,
    ) => {
      setConversations((previous) =>
        previous.map((conversation) => {
          if (conversation.id !== conversationId) return conversation;
          const messages = conversation.messages.map((message) =>
            message.id === messageId ? update(message) : message,
          );
          return { ...conversation, messages, updatedAt: Date.now() };
        }),
      );
    },
    [],
  );

  function prepareGeneration(
    text: string,
    explicitSkillIds?: string[] | null,
    conversationOverride?: Conversation | null,
  ) {
    const summaryConversation =
      conversationOverride === undefined ? activeConversation : conversationOverride;
    const selectedSkillIds = explicitSkillIds ?? summaryConversation?.skillIds ?? [];
    const resolved = resolveSkillsForMessage(text, skills, selectedSkillIds);
    const primarySkill = resolved.skills[0] ?? null;
    let providerId = selectedModel?.providerId ?? "";
    let model = selectedModel?.model ?? "";
    if (
      primarySkill?.defaultProviderId &&
      primarySkill.defaultModel &&
      modelsInfo
    ) {
      const found = findSelectedModel(
        modelsInfo.providers,
        primarySkill.defaultProviderId,
        primarySkill.defaultModel,
      );
      if (found) {
        providerId = found.providerId;
        model = found.model;
      }
    }
    const basePrompt = buildSystemPrompt({
      globalPrompt: settings.systemPrompt,
      replyStyle: settings.replyStyle,
      skills: resolved.skills,
    });
    const summaryPrompt = summaryConversation?.summary
      ? `以下是本对话更早内容的摘要，请在回答时参考：\n${summaryConversation.summary}`
      : "";
    const systemPrompt = [basePrompt, summaryPrompt]
      .filter((part) => part && part.trim())
      .join("\n\n");
    const targetModel = modelsInfo
      ? findSelectedModel(modelsInfo.providers, providerId, model)
      : null;
    const capabilities = resolveModelCapabilities(
      model,
      targetModel?.modelLabel,
      targetModel?.capabilities,
    );
    return {
      providerId,
      model,
      systemPrompt,
      skill: primarySkill,
      skills: resolved.skills,
      capabilities,
    };
  }

  function trimHistory(messages: ApiChatMessage[]): ApiChatMessage[] {
    const result = trimHistoryForWindow(messages, contextWindowTokens, {
      reserveTokens: Math.min(4096, Math.max(1024, Math.round(contextWindowTokens * 0.1))),
    });
    setHistoryTruncated((previous) =>
      previous === result.truncated ? previous : result.truncated,
    );
    return result.messages;
  }

  function apiMessagesForConversation(
    conversation: Conversation | null,
    messages: ChatMessage[],
  ): ApiChatMessage[] {
    const start = Math.min(conversation?.compactedCount ?? 0, messages.length);
    return toApiMessages(messages.slice(start));
  }

  function answerPermission(decision: "once" | "turn" | "deny") {
    setPermissionDraft("");
    permissionResolverRef.current?.(decision);
  }

  function askPermission(
    request: ToolPermissionRequest,
    signal: AbortSignal,
  ): Promise<"once" | "turn" | "deny"> {
    return new Promise((resolve) => {
      let settled = false;
      const finish = (decision: "once" | "turn" | "deny") => {
        if (settled) return;
        settled = true;
        permissionResolverRef.current = null;
        setPermissionRequest((previous) =>
          previous && previous.callId === request.callId ? null : previous,
        );
        resolve(decision);
      };
      permissionResolverRef.current = finish;
      setPermissionRequest(request);
      signal.addEventListener("abort", () => finish("deny"), { once: true });
    });
  }

  function settleSkillSave(result: SaveSkillResult) {
    const resolve = skillSaveResolverRef.current;
    skillSaveResolverRef.current = null;
    setSkillSaveRequest(null);
    setSkillSaveError("");
    resolve?.(result);
  }

  function cancelSkillSave() {
    settleSkillSave({ ok: false, error: "用户取消了保存技能。" });
  }

  function requestSaveSkillFromTool(
    input: SaveSkillInput,
    conversationId: string,
    messageId: string,
    callId: string,
  ): Promise<SaveSkillResult> {
    return new Promise((resolve) => {
      skillSaveResolverRef.current = resolve;
      setSkillSaveError("");
      setSkillDraft({
        name: input.name.slice(0, 40),
        description: input.description.slice(0, 200),
        prompt: input.prompt.slice(0, 8000),
        keywords: input.keywords,
      });
      setSkillDraftKeywords(input.keywords.slice(0, 20).join("，"));
      setSkillSaveRequest({ conversationId, messageId, callId });
    });
  }

  function confirmSkillSave() {
    const request = skillSaveRequest;
    if (!request) return;
    const check = validateSkillDraft(
      {
        ...skillDraft,
        keywords: normalizeSkillKeywords(skillDraftKeywords),
      },
      skills,
    );
    if (!check.ok) {
      setSkillSaveError(check.error);
      return;
    }
    const now = Date.now();
    const skill: Skill = {
      id: newId(),
      name: check.draft.name,
      description: check.draft.description,
      prompt: check.draft.prompt,
      keywords: check.draft.keywords,
      enabled: true,
      createdAt: now,
      updatedAt: now,
    };
    setSkills((previous) => [...previous, skill]);
    setConversations((previous) =>
      previous.map((conversation) =>
        conversation.id === request.conversationId
          ? {
              ...conversation,
              skillIds: Array.from(
                new Set([...(conversation.skillIds ?? []), skill.id]),
              ).slice(0, 12),
              updatedAt: Math.max(conversation.updatedAt, now),
            }
          : conversation,
      ),
    );
    showSkillNotice(`已保存技能「${skill.name}」并加入当前对话。`);
    settleSkillSave({ ok: true, name: skill.name });
  }

  function toggleConversationSkill(skillId: string) {
    if (!activeConversation) return;
    setConversations((previous) =>
      previous.map((conversation) => {
        if (conversation.id !== activeConversation.id) return conversation;
        const current = conversation.skillIds ?? [];
        const next = current.includes(skillId)
          ? current.filter((id) => id !== skillId)
          : [...current, skillId];
        return {
          ...conversation,
          ...(next.length > 0 ? { skillIds: next.slice(0, 12) } : { skillIds: undefined }),
          updatedAt: Math.max(conversation.updatedAt, Date.now()),
        };
      }),
    );
  }

  async function handleSummarizeSkill(messageId: string) {
    if (!activeConversation || summarizingSkillId || busy) return;
    const message = activeConversation.messages.find((item) => item.id === messageId);
    if (!message || message.role !== "assistant" || !message.content.trim()) return;
    if (!selectedModel || !modelsInfo?.configured) {
      showSkillNotice("请先配置并选择对话模型。");
      return;
    }
    const controller = new AbortController();
    setSummarizingSkillId(messageId);
    showSkillNotice("正在把这条回复总结为技能…");
    try {
      let raw = "";
      const result = await streamChat(
        {
          providerId: selectedModel.providerId,
          model: selectedModel.model,
          messages: [
            {
              role: "user",
              content: `请从下面这段助手回复中提炼一个可复用的技能：\n\n${message.content.slice(0, 20000)}`,
            },
          ],
          systemPrompt: SKILL_DISTILL_PROMPT,
          temperature: 0.2,
        },
        {
          signal: controller.signal,
          idleTimeoutMs: (settings.chatIdleTimeoutSec ?? 120) * 1000,
          onDelta: (text) => {
            raw += text;
          },
        },
      );
      if (!result.ok) throw new Error(result.error || "模型没有返回内容。");
      const draft = parseSkillDraft(raw);
      if (!draft) throw new Error("模型没有返回可用的技能草稿，请重试。");
      setSkillDraft(draft);
      setSkillDraftKeywords(draft.keywords.join("，"));
      setSkillSaveError("");
      setSkillSaveRequest({
        conversationId: activeConversation.id,
        messageId,
        callId: null,
      });
      showSkillNotice("");
    } catch (error) {
      logDiagnosticError("chat", error);
      showSkillNotice(
        error instanceof Error ? error.message : "总结技能失败，请重试。",
      );
    } finally {
      setSummarizingSkillId(null);
    }
  }

  function updateToolRecord(
    conversationId: string,
    messageId: string,
    toolCallId: string,
    patch: Partial<ToolCallRecord>,
  ) {
    patchMessage(conversationId, messageId, (message) => ({
      ...message,
      toolCalls: (message.toolCalls ?? []).map((record) =>
        record.id === toolCallId ? { ...record, ...patch } : record,
      ),
    }));
  }

  async function runGeneration(
    conversationId: string,
    assistantId: string,
    apiMessages: ApiChatMessage[],
    overrides?: {
      providerId: string;
      model: string;
      systemPrompt: string;
      capabilities?: ReturnType<typeof resolveModelCapabilities>;
    },
  ) {
    const providerId = overrides?.providerId || (selectedModel?.providerId ?? "");
    const model = overrides?.model || (selectedModel?.model ?? "");
    if (!sessionId || !modelsInfo?.configured || !providerId || !model) {
      logDiagnostic("warn", "chat", "No configured model is available for generation.");
      patchMessage(conversationId, assistantId, (message) => ({
        ...message,
        status: "error",
        error: "还没有可用的服务商和模型，请先在设置里添加。",
      }));
      setLiveStatus("生成失败。");
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setGenerating({ conversationId, messageId: assistantId });
    setLiveStatus("正在生成回复。");
    const isCurrent = () => abortRef.current === controller;
    const idleTimeoutSec =
      typeof settings.chatIdleTimeoutSec === "number" &&
      Number.isFinite(settings.chatIdleTimeoutSec)
        ? settings.chatIdleTimeoutSec
        : CLIENT_CONFIG.chatIdleTimeoutMs / 1000;
    const baseSystemPrompt = overrides?.systemPrompt ?? settings.systemPrompt;
    const capabilities =
      overrides?.capabilities ??
      resolveModelCapabilities(model, selectedModel?.modelLabel, selectedModel?.capabilities);
    let activeProviderId = providerId;
    let activeModel = model;
    let activeCapabilities = capabilities;
    let toolsSupportedHere = capabilities.tools;
    const tools = getToolDefinitions();
    const history: ApiChatMessage[] = [...apiMessages];
    let received = "";
    let receivedReasoning = "";
    let receivedFiles = 0;
    let toolCount = 0;
    let fallbackMode = false;
    let fallbackModelTried = false;
    let step = 0;

    try {
      while (step < MAX_TOOL_STEPS) {
        let stepText = "";
        let pendingText = "";
        let flushTimer: number | null = null;
        const flushText = () => {
          if (!pendingText) return;
          const chunk = pendingText;
          pendingText = "";
          patchMessage(conversationId, assistantId, (message) => ({
            ...message,
            content: message.content + chunk,
          }));
        };
        setLiveStatus(step === 0 ? "正在生成回复。" : "正在继续回答。");
        const systemPrompt = [
          baseSystemPrompt,
          ...(toolsSupportedHere
            ? [
                fallbackMode
                  ? buildFallbackToolInstruction(directories)
                  : buildToolSystemPrompt(directories),
              ]
            : []),
        ]
          .filter((part) => part && part.trim())
          .join("\n\n");
        const runStepStream = (streamProvider: string, streamModel: string, caps: typeof capabilities) =>
          streamChat(
            {
              messages: trimHistory(history),
              providerId: streamProvider,
              model: streamModel,
              temperature:
                settings.temperature ?? modelsInfo.defaults.temperature,
              systemPrompt,
              tools: toolsSupportedHere && !fallbackMode ? tools : undefined,
              reasoningEffort: caps.reasoning ? reasoningEffort : undefined,
            },
            {
              signal: controller.signal,
              idleTimeoutMs: idleTimeoutSec * 1000,
              onDelta: (text) => {
                stepText += text;
                received += text;
                pendingText += text;
                if (flushTimer === null) {
                  flushTimer = window.setTimeout(() => {
                    flushTimer = null;
                    flushText();
                  }, 60);
                }
              },
              onReasoning: (text) => {
                receivedReasoning += text;
                patchMessage(conversationId, assistantId, (message) => ({
                  ...message,
                  reasoning: (message.reasoning ?? "") + text,
                }));
              },
            },
          );
        const retries = Math.max(0, Math.min(3, settings.chatRetries ?? 0));
        let result = await runStepStream(activeProviderId, activeModel, activeCapabilities);
        for (let attempt = 0; attempt < retries; attempt += 1) {
          if (flushTimer !== null) {
            window.clearTimeout(flushTimer);
            flushTimer = null;
          }
          flushText();
          if (
            result.ok ||
            result.cancelled ||
            controller.signal.aborted ||
            stepText ||
            (!fallbackMode && toolsSupportedHere && isToolProtocolError(result.error, result.status))
          ) {
            break;
          }
          setLiveStatus(`连接失败，正在重试（${attempt + 1}/${retries}）…`);
          await new Promise((resolve) => window.setTimeout(resolve, 400 * (attempt + 1)));
          if (controller.signal.aborted) break;
          result = await runStepStream(activeProviderId, activeModel, activeCapabilities);
        }
        if (flushTimer !== null) {
          window.clearTimeout(flushTimer);
          flushTimer = null;
        }
        flushText();
        if (
          !result.ok &&
          !result.cancelled &&
          !controller.signal.aborted &&
          !received.trim() &&
          !receivedReasoning.trim() &&
          toolCount === 0 &&
          !fallbackModelTried &&
          settings.fallbackProviderId &&
          settings.fallbackModel &&
          !(toolsSupportedHere && isToolProtocolError(result.error, result.status))
        ) {
          const fallback = modelsInfo
            ? findSelectedModel(modelsInfo.providers, settings.fallbackProviderId, settings.fallbackModel)
            : null;
          if (fallback && (fallback.providerId !== activeProviderId || fallback.model !== activeModel)) {
            fallbackModelTried = true;
            activeProviderId = fallback.providerId;
            activeModel = fallback.model;
            activeCapabilities = resolveModelCapabilities(
              fallback.model,
              fallback.modelLabel,
              fallback.capabilities,
            );
            toolsSupportedHere = activeCapabilities.tools;
            logDiagnostic(
              "warn",
              "chat",
              "Primary model failed; retrying with fallback model.",
              `fallback=${fallback.providerId}/${fallback.model}`,
            );
            setLiveStatus("主模型不可用，正在切换备用模型重试…");
            result = await runStepStream(activeProviderId, activeModel, activeCapabilities);
          }
        }

        if (!isCurrent()) return;
        if (controller.signal.aborted || (!result.ok && result.cancelled)) {
          patchMessage(conversationId, assistantId, (message) => ({
            ...message,
            status: "stopped",
            timing: result.timing ?? message.timing,
            toolCalls: (message.toolCalls ?? []).map((record) =>
              record.status === "running" ||
              record.status === "awaiting_permission"
                ? { ...record, status: "cancelled" as const }
                : record,
            ),
          }));
          setLiveStatus("生成已停止。");
          return;
        }
        if (
          !result.ok &&
          !fallbackMode &&
          toolsSupportedHere &&
          isToolProtocolError(result.error, result.status)
        ) {
          logDiagnostic(
            "warn",
            "chat",
            "Native tool protocol rejected; retrying with text tool instructions.",
            `provider=${activeProviderId} model=${activeModel} status=${result.status ?? ""}\n${result.error ?? ""}`,
          );
          fallbackMode = true;
          if (stepText) {
            patchMessage(conversationId, assistantId, (message) => ({
              ...message,
              content: message.content.slice(
                0,
                Math.max(0, message.content.length - stepText.length),
              ),
            }));
            received = received.slice(0, Math.max(0, received.length - stepText.length));
          }
          setLiveStatus("当前模型不支持原生工具调用，改用文本工具指令重试…");
          continue;
        }
        if (!result.ok) {
          logDiagnostic(
            "error",
            "chat",
            result.error ?? "生成失败。",
            `provider=${activeProviderId} model=${activeModel} status=${result.status ?? ""}`,
          );
          patchMessage(conversationId, assistantId, (message) => ({
            ...message,
            status: "error",
            error: result.error,
            timing: result.timing ?? message.timing,
          }));
          setLiveStatus("生成失败。");
          return;
        }

        let calls = toolsSupportedHere ? (result.toolCalls ?? []) : [];
        if (calls.length === 0 && toolsSupportedHere && stepText.includes("<lume-tool>")) {
          const parsedFallback = extractFallbackToolCalls(stepText);
          if (parsedFallback) {
            calls = parsedFallback.calls;
            const rawStepLength = stepText.length;
            patchMessage(conversationId, assistantId, (message) => ({
              ...message,
              content:
                message.content.slice(
                  0,
                  Math.max(0, message.content.length - rawStepLength),
                ) + parsedFallback.text,
            }));
            received =
              received.slice(0, Math.max(0, received.length - rawStepLength)) +
              parsedFallback.text;
            stepText = parsedFallback.text;
          }
        }
        if (calls.length === 0) {
          if (
            !received.trim() &&
            !receivedReasoning.trim() &&
            receivedFiles === 0 &&
            toolCount === 0
          ) {
            patchMessage(conversationId, assistantId, (message) => ({
              ...message,
              status: "error",
              error: "模型没有返回内容，请重试。",
              timing: result.timing,
            }));
            setLiveStatus("生成失败。");
          } else {
            patchMessage(conversationId, assistantId, (message) => ({
              ...message,
              status: "done",
              error: undefined,
              timing: result.timing,
            }));
            setLiveStatus("回复已生成。");
          }
          return;
        }

        history.push({
          role: "assistant",
          content: stepText,
          toolCalls: calls.map((call) => ({
            id: call.id,
            name: call.name,
            arguments: call.arguments,
          })),
        });

        for (const call of calls) {
          if (controller.signal.aborted || !isCurrent()) return;
          toolCount += 1;
          const rawArguments = call.arguments || "";
          let parsed: Record<string, unknown>;
          try {
            parsed = parseToolArguments(rawArguments);
          } catch {
            patchMessage(conversationId, assistantId, (message) => ({
              ...message,
              toolCalls: [
                ...(message.toolCalls ?? []),
                {
                  id: call.id,
                  name: call.name,
                  arguments: rawArguments,
                  status: "failed",
                  summary: "工具参数无效",
                  error: "工具参数不是有效的 JSON 对象。",
                  createdAt: Date.now(),
                  finishedAt: Date.now(),
                },
              ],
            }));
            history.push({
              role: "tool",
              content: "工具调用失败：参数不是有效的 JSON 对象。",
              toolCallId: call.id,
              name: call.name,
            });
            continue;
          }

          const view = describeToolCall(call.name, parsed);
          const needs = getToolPermissionNeeds(call.name, parsed);
          const record: ToolCallRecord = {
            id: call.id,
            name: call.name,
            arguments: rawArguments,
            status: "awaiting_permission",
            summary: view.title,
            createdAt: Date.now(),
          };
          patchMessage(conversationId, assistantId, (message) => ({
            ...message,
            toolCalls: [...(message.toolCalls ?? []), record],
          }));

          let deniedByPolicy = false;
          const askedNeeds: Array<
            ToolPermissionNeed & { key: string }
          > = [];
          for (const need of needs) {
            const policy =
              need.category === "read"
                ? settings.fileReadPolicy ?? "ask"
                : settings.fileWritePolicy ?? "ask";
            if (policy === "deny") {
              deniedByPolicy = true;
              break;
            }
            if (policy === "ask") {
              const directory = findAuthorizedDirectory(
                directories,
                need.directory,
              );
              const key = `${need.category}:${directory?.uri ?? need.directory.toLowerCase()}`;
              if (!turnAllowedRef.current.has(key)) {
                askedNeeds.push({ ...need, key });
              }
            }
          }

          if (deniedByPolicy) {
            logAudit("permission", "工具访问被策略拒绝", "denied", `${call.name} · ${view.title}`);
            updateToolRecord(conversationId, assistantId, call.id, {
              status: "denied",
              error: "权限设置禁止了这个操作。",
              finishedAt: Date.now(),
            });
            history.push({
              role: "tool",
              content: `操作被拒绝：权限设置禁止了 ${view.title}。请向用户说明并继续回答，不要重复尝试。`,
              toolCallId: call.id,
              name: call.name,
            });
            continue;
          }

          if (askedNeeds.length > 0) {
            setLiveStatus("等待用户授权。");
            const decision = await askPermission(
              {
                conversationId,
                messageId: assistantId,
                callId: call.id,
                toolName: call.name,
                arguments: rawArguments,
                needs: askedNeeds.map(({ category, directory, label }) => ({
                  category,
                  directory,
                  label,
                })),
              },
              controller.signal,
            );
            if (!isCurrent()) return;
            if (controller.signal.aborted) {
              updateToolRecord(conversationId, assistantId, call.id, {
                status: "cancelled",
                finishedAt: Date.now(),
              });
              return;
            }
            if (decision === "deny") {
              logAudit("permission", "工具访问被用户拒绝", "denied", `${call.name} · ${view.title}`);
              updateToolRecord(conversationId, assistantId, call.id, {
                status: "denied",
                error: "用户拒绝了此操作。",
                finishedAt: Date.now(),
              });
              history.push({
                role: "tool",
                content: `用户拒绝了 ${view.title} 的授权请求。请尊重用户，继续完成回答，必要时说明需要授权的原因。`,
                toolCallId: call.id,
                name: call.name,
              });
              continue;
            }
            if (decision === "turn") {
              logAudit("permission", "工具访问已本轮允许", "allowed", `${call.name} · ${view.title}`);
              for (const need of askedNeeds) {
                turnAllowedRef.current.add(need.key);
              }
              updateToolRecord(conversationId, assistantId, call.id, {
                permission: "turn",
              });
            } else {
              logAudit("permission", "工具访问已单次允许", "allowed", `${call.name} · ${view.title}`);
              updateToolRecord(conversationId, assistantId, call.id, {
                permission: "once",
              });
            }
          }

          updateToolRecord(conversationId, assistantId, call.id, {
            status: "running",
          });
          setLiveStatus(`正在执行工具：${view.title}…`);
          const outcome = await executeToolCall(
            call.name,
            rawArguments,
            {
              callId: call.id,
              settings,
              directories,
              mediaModels: mediaInfo,
              signal: controller.signal,
              requestSaveSkill: (input) =>
                requestSaveSkillFromTool(
                  input,
                  conversationId,
                  assistantId,
                  call.id,
                ),
            },
          );
          if (!isCurrent()) return;
          if (outcome.files?.length) {
            receivedFiles += outcome.files.length;
            patchMessage(conversationId, assistantId, (message) => ({
              ...message,
              files: [...(message.files ?? []), ...outcome.files!],
            }));
          }
          if (outcome.media?.length) {
            for (const item of outcome.media) {
              handleMediaCreated({
                kind: item.kind,
                file: item.file,
                prompt: item.prompt,
                providerName: item.providerName,
                modelId: item.modelId,
                conversationId,
                createdAt: Date.now(),
              });
            }
          }
          updateToolRecord(conversationId, assistantId, call.id, {
            status: outcome.ok
              ? "done"
              : outcome.error === "已取消"
                ? "cancelled"
                : "failed",
            summary: outcome.summary,
            result: outcome.resultText,
            error: outcome.error,
            finishedAt: Date.now(),
          });
          if (!outcome.ok && outcome.error !== "已取消") {
            logDiagnostic(
              "warn",
              "tool",
              `${call.name}: ${outcome.error ?? "执行失败"}`,
              `provider=${providerId} model=${model}`,
            );
          }
          history.push({
            role: "tool",
            content: outcome.resultText || outcome.error || "(无输出)",
            toolCallId: call.id,
            name: call.name,
          });
          if (controller.signal.aborted) {
            patchMessage(conversationId, assistantId, (message) => ({
              ...message,
              status: "stopped",
            }));
            setLiveStatus("生成已停止。");
            return;
          }
        }

        if (step === MAX_TOOL_STEPS - 1) {
          patchMessage(conversationId, assistantId, (message) => ({
            ...message,
            status: "error",
            error: "工具调用步骤过多，已停止。",
          }));
          setLiveStatus("生成失败。");
        }
        step += 1;
      }
    } catch (error) {
      if (!isCurrent()) return;
      if (!controller.signal.aborted) {
        logDiagnosticError(
          "chat",
          error,
          `provider=${providerId} model=${model} conversation=${conversationId}`,
        );
      }
      if (controller.signal.aborted) {
        patchMessage(conversationId, assistantId, (message) => ({
          ...message,
          status: "stopped",
        }));
        setLiveStatus("生成已停止。");
      } else {
        const raw = error instanceof Error ? error.message : "";
        const message =
          !raw || /failed to fetch|networkerror|load failed/i.test(raw)
            ? "网络连接失败，请检查网络后重试。"
            : raw;
        patchMessage(conversationId, assistantId, (messageItem) => ({
          ...messageItem,
          status: "error",
          error: message,
        }));
        setLiveStatus("生成失败。");
      }
    } finally {
      if (permissionResolverRef.current) {
        permissionResolverRef.current = null;
        setPermissionRequest(null);
      }
      const current = abortRef.current === controller;
      if (current) abortRef.current = null;
      setGenerating((previous) =>
        previous && previous.messageId === assistantId ? null : previous,
      );
    }
  }

  function appendPendingAttachments(conversationId: string, files: ChatFile[]): void {
    if (files.length === 0) return;
    setPendingAttachments((previous) => {
      const current = previous[conversationId] ?? [];
      const known = new Set(current.map((item) => item.id));
      const added = files.filter((item) => !known.has(item.id));
      if (added.length === 0) return previous;
      return { ...previous, [conversationId]: [...current, ...added] };
    });
  }

  async function readFileAsBase64(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = typeof reader.result === "string" ? reader.result : "";
        const comma = result.indexOf(",");
        resolve(comma >= 0 ? result.slice(comma + 1) : result);
      };
      reader.onerror = () => reject(new Error("读取附件失败。"));
      reader.readAsDataURL(file);
    });
  }

  async function registerWebFiles(conversationId: string, files: File[]): Promise<void> {
    setUploadingAttachments((previous) => ({
      ...previous,
      [conversationId]: (previous[conversationId] ?? 0) + files.length,
    }));
    await Promise.all(
      files.map(async (file) => {
        try {
          const extension = file.name.split(".").pop()?.toLowerCase() || "bin";
          const id = `up-${newId()}.${extension}`;
          const base64 = await readFileAsBase64(file);
          const mime = file.type || "application/octet-stream";
          registerEphemeralAttachment(id, base64, mime, file.size);
          appendPendingAttachments(conversationId, [
            {
              id,
              url: URL.createObjectURL(file),
              name: file.name,
              mime,
              bytes: file.size,
            },
          ]);
        } catch (error) {
          const message = error instanceof Error ? error.message : "读取附件失败。";
          setAttachmentErrors((previous) => {
            const current = previous[conversationId];
            return {
              ...previous,
              [conversationId]: current ? `${current}；${message}` : message,
            };
          });
        } finally {
          setUploadingAttachments((previous) => ({
            ...previous,
            [conversationId]: Math.max(0, (previous[conversationId] ?? 0) - 1),
          }));
        }
      }),
    );
  }

  function handleAddAttachments(files: FileList | null): void {
    if (!activeConversation || activeGenerating) return;
    const list = Array.from(files ?? []);
    if (list.length === 0) return;
    const conversationId = activeConversation.id;
    const current = pendingAttachments[conversationId]?.length ?? 0;
    const inFlight = uploadingAttachments[conversationId] ?? 0;
    const slots = Math.max(0, 8 - current - inFlight);
    if (slots === 0) {
      setAttachmentErrors((previous) => ({
        ...previous,
        [conversationId]: "一条消息最多添加 8 个附件。",
      }));
      return;
    }
    const accepted = list.slice(0, slots);
    setAttachmentErrors((previous) => ({
      ...previous,
      [conversationId]:
        accepted.length < list.length
          ? `一条消息最多添加 8 个附件，已保留前 ${slots} 个。`
          : "",
    }));
    void registerWebFiles(conversationId, accepted);
  }

  async function handlePickAttachments(
    kind: "files" | "images" | "camera" = "files",
  ): Promise<void> {
    if (!activeConversation || activeGenerating || busy) return;
    const conversationId = activeConversation.id;
    const current = pendingAttachments[conversationId]?.length ?? 0;
    const inFlight = uploadingAttachments[conversationId] ?? 0;
    const slots = Math.max(0, 8 - current - inFlight);
    if (slots === 0) {
      setAttachmentErrors((previous) => ({
        ...previous,
        [conversationId]: "一条消息最多添加 8 个附件。",
      }));
      return;
    }
    setAttachmentErrors((previous) => ({ ...previous, [conversationId]: "" }));
    setUploadingAttachments((previous) => ({
      ...previous,
      [conversationId]: (previous[conversationId] ?? 0) + 1,
    }));
    try {
      const result =
        kind === "images"
          ? await LumeFiles.pickImages({ maxCount: slots })
          : kind === "camera"
            ? await LumeFiles.takePhoto()
            : await LumeFiles.pickFiles({ maxCount: slots });
      const picked = result.files.map(toChatAttachment);
      if (picked.length > slots) {
        setAttachmentErrors((previous) => ({
          ...previous,
          [conversationId]: `一条消息最多添加 8 个附件，已保留前 ${slots} 个。`,
        }));
      } else if (result.errors?.length) {
        setAttachmentErrors((previous) => ({
          ...previous,
          [conversationId]: result.errors!.join("；"),
        }));
      }
      appendPendingAttachments(conversationId, picked.slice(0, slots));
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "选择附件失败，请稍后重试。";
      if (!/取消/.test(message)) {
        setAttachmentErrors((previous) => ({
          ...previous,
          [conversationId]: message,
        }));
      }
    } finally {
      setUploadingAttachments((previous) => ({
        ...previous,
        [conversationId]: Math.max(0, (previous[conversationId] ?? 0) - 1),
      }));
    }
  }

  function handleRemoveAttachment(fileId: string): void {
    if (!activeId) return;
    unregisterEphemeralAttachment(fileId);
    setPendingAttachments((previous) => ({
      ...previous,
      [activeId]: (previous[activeId] ?? []).filter((file) => file.id !== fileId),
    }));
  }

  async function summarizeForConversation(
    conversation: Conversation,
  ): Promise<{ summary: string; compactedCount: number } | null> {
    const messages = conversation.messages;
    let olderCount = messages.length - Math.min(COMPACT_KEEP_MESSAGES, messages.length);
    while (olderCount > 0 && messages[olderCount]?.role !== "user") olderCount -= 1;
    if (olderCount <= 0) return null;
    const transcript = buildCompactionTranscript(
      messages.slice(0, olderCount),
      Math.min(9000, CLIENT_CONFIG.maxMessageChars - 1000),
    );
    if (!transcript.trim()) return null;
    const providerId = selectedModel?.providerId ?? settings.providerId ?? "";
    const model = selectedModel?.model ?? settings.model ?? "";
    if (!providerId || !model) return null;
    const capabilities = resolveModelCapabilities(
      model,
      selectedModel?.modelLabel,
      selectedModel?.capabilities,
    );
    let output = "";
    const idleSec =
      typeof settings.chatIdleTimeoutSec === "number"
        ? settings.chatIdleTimeoutSec
        : CLIENT_CONFIG.chatIdleTimeoutMs / 1000;
    const result = await streamChat(
      {
        messages: [
          {
            role: "user",
            content:
              "请把下面这段对话压缩成简洁准确的中文摘要，保留关键事实、决定、数字、文件与待办事项，只输出摘要正文：\n\n" +
              transcript,
          },
        ],
        providerId,
        model,
        temperature: 0.2,
        systemPrompt: "你是对话摘要助手。只输出精炼的摘要正文，不要寒暄。",
        reasoningEffort: capabilities.reasoning ? "low" : undefined,
      },
      {
        idleTimeoutMs: idleSec * 1000,
        onDelta: (text) => {
          output += text;
        },
      },
    );
    if (!result.ok || !output.trim()) {
      logDiagnostic(
        "warn",
        "context",
        `Context compaction failed: ${result.ok ? "empty summary" : (result.error ?? "unknown error")}`,
      );
      return null;
    }
    const summary = [conversation.summary?.trim(), output.trim()]
      .filter(Boolean)
      .join("\n\n");
    return { summary, compactedCount: olderCount };
  }

  async function handleCompactContext() {
    if (!activeConversation || busy || compacting || !canChat) return;
    const conversation = activeConversation;
    setCompacting(true);
    setLiveStatus("正在压缩上下文…");
    try {
      const compacted = await summarizeForConversation(conversation);
      if (!compacted) {
        setLiveStatus("上下文压缩失败，请稍后重试。");
        return;
      }
      setConversations((previous) =>
        previous.map((item) =>
          item.id === conversation.id
            ? {
                ...item,
                summary: compacted.summary,
                compactedCount: compacted.compactedCount,
                updatedAt: Date.now(),
              }
            : item,
        ),
      );
      logDiagnostic(
        "info",
        "context",
        `Context compacted (${compacted.compactedCount} messages).`,
      );
      setLiveStatus("上下文已压缩。");
    } catch (error) {
      logDiagnosticError("context", error);
      setLiveStatus("上下文压缩失败，请稍后重试。");
    } finally {
      setCompacting(false);
    }
  }

  async function handleExportBackup() {
    try {
      const backup = buildBackup({ conversations, activeByKind, settings, skills });
      const fileName = await saveBackupFile(backup);
      logAudit("backup", "导出备份", "allowed", fileName);
      setLiveStatus(`备份已导出：${fileName}`);
    } catch (error) {
      logDiagnosticError("backup", error);
      const message = error instanceof Error ? error.message : "导出备份失败。";
      logAudit("backup", "导出备份", "error", message);
      setLiveStatus(message);
      window.alert(message);
    }
  }

  async function handleImportBackup() {
    try {
      const picked = await pickBackupFile();
      if (!picked) return;
      const parsed = parseBackup(picked.text);
      if (
        !window.confirm(
          `导入备份「${picked.name}」将替换当前会话、设置与技能，是否继续？`,
        )
      ) {
        logAudit("backup", "导入备份", "denied", picked.name);
        return;
      }
      if (conversations.length > 0) {
        try {
          await saveBackupFile(
            buildBackup({ conversations, activeByKind, settings, skills }),
          );
        } catch {
          /* Best-effort safety backup before import. */
        }
      }
      setConversations(parsed.conversations);
      setActiveByKind(parsed.activeByKind);
      setSettings(parsed.settings);
      setSkills(parsed.skills);
      const importedLibrary = loadMediaLibrary(parsed.conversations).items;
      setMediaLibrary(importedLibrary);
      setFileLibrary(buildFileLibrary(parsed.conversations, importedLibrary, []));
      chatSnapshotRef.current = {
        conversations: parsed.conversations,
        activeByKind: parsed.activeByKind,
      };
      flushConversationsPersisted(parsed.conversations, parsed.activeByKind);
      saveSettings(parsed.settings);
      saveSkills(parsed.skills);
      logDiagnostic("info", "backup", `Backup imported: ${picked.name}`);
      logAudit("backup", "导入备份", "allowed", picked.name);
      setLiveStatus("备份已导入。");
    } catch (error) {
      logDiagnosticError("backup", error);
      const message = error instanceof Error ? error.message : "导入备份失败。";
      logAudit("backup", "导入备份", "error", message);
      setLiveStatus(message);
      window.alert(message);
    }
  }

  function handleBranchMessage(messageId: string) {
    if (!activeConversation || busy || mediaBusy) return;
    const index = activeConversation.messages.findIndex((item) => item.id === messageId);
    if (index < 0) return;
    const now = Date.now();
    const copied = activeConversation.messages
      .slice(0, index + 1)
      .map((item) => ({ ...item, id: newId(), createdAt: now }));
    const base = createConversationOfKind("chat");
    const branched: Conversation = {
      ...base,
      title: `${activeConversation.title || "新对话"} · 分支`,
      messages: copied,
      updatedAt: now,
      createdAt: now,
    };
    setConversations((previous) => [branched, ...previous]);
    setActiveByKind((previous) => ({ ...previous, chat: branched.id }));
    if (mode !== "chat") setMode("chat");
    setSidebarOpen(false);
    setNearBottom(true);
    setLiveStatus("已从该消息创建分支。");
  }

  function handleTogglePin(id: string) {
    setConversations((previous) =>
      previous.map((conversation) =>
        conversation.id === id
          ? { ...conversation, pinned: !conversation.pinned }
          : conversation,
      ),
    );
  }

  function handleSetTags(id: string, tags: string[]) {
    setConversations((previous) =>
      previous.map((conversation) =>
        conversation.id === id ? { ...conversation, tags } : conversation,
      ),
    );
  }

  function handleBatchArchive(ids: string[]) {
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    const nextConversations = conversations.map((conversation) =>
      idSet.has(conversation.id)
        ? { ...conversation, archived: true, updatedAt: Date.now() }
        : conversation,
    );
    const nextActive = { ...activeByKind };
    for (const kind of ["chat", "image", "video"] as const) {
      if (!idSet.has(nextActive[kind])) continue;
      const candidate = nextConversations.find(
        (conversation) =>
          conversation.kind === kind &&
          !conversation.archived &&
          !idSet.has(conversation.id),
      );
      if (candidate) {
        nextActive[kind] = candidate.id;
      } else {
        const fresh = createConversationOfKind(kind);
        nextConversations.unshift(fresh);
        nextActive[kind] = fresh.id;
      }
    }
    setConversations(nextConversations);
    setActiveByKind(nextActive);
    if (busy && generating && idSet.has(generating.conversationId)) {
      abortRef.current?.abort();
    }
    setLiveStatus(`已归档 ${ids.length} 个会话。`);
  }

  function handleBatchDelete(ids: string[]) {
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    if (busy && generating && idSet.has(generating.conversationId)) {
      abortRef.current?.abort();
    }
    const nextConversations = conversations.filter(
      (conversation) => !idSet.has(conversation.id),
    );
    const nextActive = { ...activeByKind };
    for (const kind of ["chat", "image", "video"] as const) {
      if (!idSet.has(nextActive[kind])) continue;
      const candidate = nextConversations.find(
        (conversation) => conversation.kind === kind && !conversation.archived,
      );
      if (candidate) {
        nextActive[kind] = candidate.id;
      } else {
        const fresh = createConversationOfKind(kind);
        nextConversations.unshift(fresh);
        nextActive[kind] = fresh.id;
      }
    }
    setConversations(nextConversations);
    setActiveByKind(nextActive);
    setLiveStatus(`已删除 ${ids.length} 个会话。`);
  }

  function handleContinueMessage(messageId: string) {
    if (!activeConversation || busy || mediaBusy || !canChat) return;
    const index = activeConversation.messages.findIndex((item) => item.id === messageId);
    if (index < 0) return;
    turnAllowedRef.current.clear();
    const now = Date.now();
    const prior = activeConversation.messages.slice(0, index + 1);
    const userMessage: ChatMessage = {
      id: newId(),
      role: "user",
      content: "请继续上文，从中断处接着回答，不要重复已经输出的内容。",
      createdAt: now,
      status: "done",
    };
    const assistantMessage: ChatMessage = {
      id: newId(),
      role: "assistant",
      content: "",
      createdAt: now + 1,
      status: "streaming",
    };
    const updatedMessages = [...prior, userMessage, assistantMessage];
    setConversations((previous) =>
      previous.map((conversation) =>
        conversation.id === activeConversation.id
          ? { ...conversation, messages: updatedMessages, updatedAt: now }
          : conversation,
      ),
    );
    nearBottomRef.current = true;
    setNearBottom(true);
    const apiMessages = trimHistory(
      apiMessagesForConversation(activeConversation, updatedMessages),
    );
    const generation = prepareGeneration(userMessage.content, null, activeConversation);
    void runGeneration(
      activeConversation.id,
      assistantMessage.id,
      apiMessages,
      generation,
    );
  }

  async function handleSend() {
    if (!activeConversation || !canChat || compacting) return;
    if (busy && !activeGenerating) return;
    if (activeAttachmentUploads > 0) return;
    const text = activeDraft.trim();
    const attachments = activeAttachments;
    if (!text && attachments.length === 0) return;
    let workingConversation = activeConversation;
    if (
      settings.autoCompact &&
      activeConversation.messages.length - (activeConversation.compactedCount ?? 0) >=
        COMPACT_MIN_MESSAGES &&
      contextUsage.percent >= COMPACT_TRIGGER_RATIO * 100
    ) {
      setCompacting(true);
      setLiveStatus("上下文较长，正在自动压缩…");
      try {
        const compacted = await summarizeForConversation(activeConversation);
        if (compacted) {
          workingConversation = {
            ...activeConversation,
            summary: compacted.summary,
            compactedCount: compacted.compactedCount,
            updatedAt: Date.now(),
          };
          setConversations((previous) =>
            previous.map((item) =>
              item.id === activeConversation.id
                ? {
                    ...item,
                    summary: compacted.summary,
                    compactedCount: compacted.compactedCount,
                    updatedAt: Date.now(),
                  }
                : item,
            ),
          );
        }
      } catch (error) {
        logDiagnosticError("context", error);
      } finally {
        setCompacting(false);
      }
    }
    turnAllowedRef.current.clear();
    const resolved = resolveSkillsForMessage(
      text,
      skills,
      workingConversation.skillIds,
    );
    const triggeredSkills = resolved.skills;
    const userContent = resolved.content;
    const triggeredSkill = triggeredSkills[0] ?? null;
    const interjecting = activeGenerating && generating !== null;
    if (interjecting) abortRef.current?.abort();

    const baseMessages = interjecting
      ? workingConversation.messages.map((message) =>
          message.id === generating.messageId
            ? { ...message, status: "stopped" as const, interrupted: true }
            : message,
        )
      : workingConversation.messages;

    const now = Date.now();
    const userMessage: ChatMessage = {
      id: newId(),
      role: "user",
      content: userContent,
      createdAt: now,
      status: "done",
      ...(interjecting ? { interjected: true } : {}),
      ...(triggeredSkill ? { skillId: triggeredSkill.id } : {}),
      ...(triggeredSkills.length > 0
        ? { skillIds: triggeredSkills.map((skill) => skill.id) }
        : {}),
      ...(attachments.length > 0 ? { attachments } : {}),
    };
    const assistantMessage: ChatMessage = {
      id: newId(),
      role: "assistant",
      content: "",
      createdAt: now + 1,
      status: "streaming",
    };
    const updatedMessages = [
      ...baseMessages,
      userMessage,
      assistantMessage,
    ];
    const shouldTitle =
      workingConversation.messages.length === 0 &&
      (!workingConversation.title || workingConversation.title === "新对话");

    setConversations((previous) =>
      previous.map((conversation) =>
        conversation.id === workingConversation.id
          ? {
              ...conversation,
              summary: workingConversation.summary,
              compactedCount: workingConversation.compactedCount,
              title: shouldTitle
                ? titleFromText(userContent || attachments[0]?.name || "附件对话")
                : conversation.title,
              messages: updatedMessages,
              updatedAt: now,
            }
          : conversation,
      ),
    );
    setDrafts((previous) => ({ ...previous, [workingConversation.id]: "" }));
    setPendingAttachments((previous) => ({
      ...previous,
      [workingConversation.id]: [],
    }));
    setAttachmentErrors((previous) => ({
      ...previous,
      [workingConversation.id]: "",
    }));
    nearBottomRef.current = true;
    setNearBottom(true);
    const apiMessages = trimHistory(
      apiMessagesForConversation(workingConversation, updatedMessages),
    );
    const generation = prepareGeneration(
      userContent,
      triggeredSkills.map((skill) => skill.id),
      workingConversation,
    );
    void runGeneration(
      workingConversation.id,
      assistantMessage.id,
      apiMessages,
      generation,
    );
  }

  function handleStop() {
    if (!generating) return;
    if (skillSaveRequest) cancelSkillSave();
    setLiveStatus("正在停止生成。");
    patchMessage(generating.conversationId, generating.messageId, (message) => ({
      ...message,
      status: "stopped",
      toolCalls: (message.toolCalls ?? []).map((record) =>
        record.status === "running" || record.status === "awaiting_permission"
          ? { ...record, status: "cancelled" as const, finishedAt: Date.now() }
          : record,
      ),
    }));
    abortRef.current?.abort();
  }

  function handlePermissionStop() {
    const request = permissionRequest;
    if (skillSaveRequest) cancelSkillSave();
    answerPermission("deny");
    if (request) {
      patchMessage(request.conversationId, request.messageId, (message) => ({
        ...message,
        status: "stopped",
        toolCalls: (message.toolCalls ?? []).map((record) =>
          record.status === "running" || record.status === "awaiting_permission"
            ? { ...record, status: "cancelled" as const, finishedAt: Date.now() }
            : record,
        ),
      }));
    }
    setLiveStatus("正在停止生成。");
    abortRef.current?.abort();
  }

  function handlePermissionInterject(text: string) {
    const request = permissionRequest;
    const content = text.trim();
    if (!request || !content || !activeConversation || !canChat) return;
    if (request.conversationId !== activeConversation.id) return;
    if (skillSaveRequest) cancelSkillSave();
    answerPermission("deny");
    abortRef.current?.abort();
    turnAllowedRef.current.clear();
    const resolved = resolveSkillsForMessage(content, skills, activeConversation.skillIds);
    const userContent = resolved.content;
    const now = Date.now();
    const baseMessages = activeConversation.messages.map((message) =>
      message.id === request.messageId
        ? {
            ...message,
            status: "stopped" as const,
            interrupted: true,
            toolCalls: (message.toolCalls ?? []).map((record) =>
              record.status === "running" ||
              record.status === "awaiting_permission"
                ? {
                    ...record,
                    status: "cancelled" as const,
                    finishedAt: Date.now(),
                  }
                : record,
            ),
          }
        : message,
    );
    const userMessage: ChatMessage = {
      id: newId(),
      role: "user",
      content: userContent,
      createdAt: now,
      status: "done",
      interjected: true,
      ...(resolved.skills[0] ? { skillId: resolved.skills[0].id } : {}),
      ...(resolved.skills.length > 0
        ? { skillIds: resolved.skills.map((skill) => skill.id) }
        : {}),
    };
    const assistantMessage: ChatMessage = {
      id: newId(),
      role: "assistant",
      content: "",
      createdAt: now + 1,
      status: "streaming",
    };
    const updatedMessages = [...baseMessages, userMessage, assistantMessage];
    setConversations((previous) =>
      previous.map((conversation) =>
        conversation.id === activeConversation.id
          ? { ...conversation, messages: updatedMessages, updatedAt: now }
          : conversation,
      ),
    );
    nearBottomRef.current = true;
    setNearBottom(true);
    const apiMessages = trimHistory(
      apiMessagesForConversation(activeConversation, updatedMessages),
    );
    const generation = prepareGeneration(
      userContent,
      resolved.skills.map((skill) => skill.id),
      activeConversation,
    );
    void runGeneration(
      activeConversation.id,
      assistantMessage.id,
      apiMessages,
      generation,
    );
  }

  function handleRegenerate(messageId: string) {
    if (!activeConversation || busy) return;
    const messages = activeConversation.messages;
    const last = messages[messages.length - 1];
    if (!last || last.id !== messageId || last.role !== "assistant") return;
    const prior = messages.slice(0, -1);
    const lastUser = prior[prior.length - 1];
    if (!lastUser || lastUser.role !== "user") return;
    turnAllowedRef.current.clear();
    const resolvedSkills = resolveSkillsForMessage(
      lastUser.content,
      skills,
      lastUser.skillIds ?? lastUser.skillId ?? activeConversation.skillIds,
    );

    const assistantMessage: ChatMessage = {
      id: newId(),
      role: "assistant",
      content: "",
      createdAt: Date.now(),
      status: "streaming",
    };
    const updatedMessages = [...prior, assistantMessage];
    setConversations((previous) =>
      previous.map((conversation) =>
        conversation.id === activeConversation.id
          ? { ...conversation, messages: updatedMessages, updatedAt: Date.now() }
          : conversation,
      ),
    );
    setNearBottom(true);
    const apiMessages = trimHistory(apiMessagesForConversation(activeConversation, prior));
    const generation = prepareGeneration(
      lastUser.content,
      resolvedSkills.skills.map((skill) => skill.id),
      activeConversation,
    );
    void runGeneration(
      activeConversation.id,
      assistantMessage.id,
      apiMessages,
      generation,
    );
  }

  function handleEditSubmit(messageId: string, content: string) {
    if (!activeConversation || busy) return;
    const index = activeConversation.messages.findIndex(
      (message) => message.id === messageId,
    );
    if (index === -1) return;
    const target = activeConversation.messages[index];
    if (target.role !== "user") return;
    turnAllowedRef.current.clear();
    const resolved = resolveSkillsForMessage(
      content,
      skills,
      activeConversation.skillIds,
    );
    const editedContent = resolved.content;
    const editedSkillIds = resolved.skills.map((skill) => skill.id);
    const editedSkillId = editedSkillIds[0];

    const before = activeConversation.messages.slice(0, index);
    const editedUser: ChatMessage = {
      ...target,
      content: editedContent,
      createdAt: Date.now(),
      status: "done",
      error: undefined,
      skillId: editedSkillId,
      skillIds: editedSkillIds.length > 0 ? editedSkillIds : undefined,
    };
    const assistantMessage: ChatMessage = {
      id: newId(),
      role: "assistant",
      content: "",
      createdAt: Date.now() + 1,
      status: "streaming",
    };
    const updatedMessages = [...before, editedUser, assistantMessage];

    const shouldRetitle =
      index === 0 &&
      (activeConversation.title === "新对话" ||
        activeConversation.title === titleFromText(target.content));

    setConversations((previous) =>
      previous.map((conversation) =>
        conversation.id === activeConversation.id
          ? {
              ...conversation,
              title: shouldRetitle ? titleFromText(editedContent) : conversation.title,
              summary: undefined,
              compactedCount: 0,
              messages: updatedMessages,
              updatedAt: Date.now(),
            }
          : conversation,
      ),
    );
    setDrafts((previous) => ({ ...previous, [activeConversation.id]: "" }));
    setNearBottom(true);
    const apiMessages = trimHistory(
      apiMessagesForConversation(activeConversation, updatedMessages),
    );
    const generation = prepareGeneration(
      editedContent,
      editedSkillIds,
      activeConversation,
    );
    void runGeneration(
      activeConversation.id,
      assistantMessage.id,
      apiMessages,
      generation,
    );
  }

  // --- conversations -------------------------------------------------------
  function focusComposer() {
    window.setTimeout(() => document.getElementById("lume-composer")?.focus(), 0);
  }

  function handleNewChat() {
    if (busy || mediaBusy) return;
    const emptyActive =
      activeConversation &&
      (mode === "chat"
        ? activeConversation.messages.length === 0
        : activeConversation.turns.length === 0);
    if (emptyActive) {
      setSidebarOpen(false);
      if (mode === "chat") focusComposer();
      return;
    }
    const conversation = createConversationOfKind(mode);
    setConversations((previous) => [conversation, ...previous]);
    setActiveByKind((previous) => ({ ...previous, [mode]: conversation.id }));
    setNearBottom(true);
    setSidebarOpen(false);
    if (mode === "chat") focusComposer();
  }

  function handleSelectConversation(id: string) {
    if (mediaBusy) return;
    const target = conversations.find((conversation) => conversation.id === id);
    if (!target) return;
    setActiveByKind((previous) => ({ ...previous, [target.kind]: id }));
    if (target.kind !== mode) setMode(target.kind);
    setSidebarOpen(false);
    setNearBottom(true);
  }

  function handleRename(id: string, title: string) {
    const cleaned = title.trim().slice(0, 80);
    if (!cleaned) return;
    setConversations((previous) =>
      previous.map((conversation) =>
        conversation.id === id ? { ...conversation, title: cleaned } : conversation,
      ),
    );
  }

  function removeConversation(targetId: string) {
    const target = conversations.find((conversation) => conversation.id === targetId);
    if (!target) return;
    if (generating?.conversationId === targetId) abortRef.current?.abort();
    const remaining = conversations.filter(
      (conversation) => conversation.id !== targetId,
    );
    const sameKind = remaining
      .filter((conversation) => conversation.kind === target.kind && !conversation.archived)
      .sort((a, b) => b.updatedAt - a.updatedAt);
    let nextConversations = remaining;
    let nextActive = activeByKind[target.kind];
    if (sameKind.length === 0) {
      const conversation = createConversationOfKind(target.kind);
      nextConversations = [conversation, ...remaining];
      nextActive = conversation.id;
    } else if (activeId === targetId || !sameKind.some((c) => c.id === nextActive)) {
      nextActive = sameKind[0].id;
    }
    setConversations(nextConversations);
    setActiveByKind((previous) => ({ ...previous, [target.kind]: nextActive }));
    if (activeId === targetId) {
      setMode(target.kind);
      setNearBottom(true);
    }
  }

  function handleDeleteConfirm() {
    if (!deleteId) return;
    removeConversation(deleteId);
    setDeleteId(null);
  }

  async function handlePickDirectory() {
    await pickAuthorizedDirectory();
    const next = loadAuthorizedDirectories();
    setDirectories(next);
    logAudit("directory", "添加授权目录", "allowed", `当前共 ${next.length} 个目录`);
  }

  function handleRemoveDirectory(uri: string) {
    const target = directories.find((directory) => directory.uri === uri);
    const next = removeAuthorizedDirectory(uri);
    setDirectories(next);
    logAudit("directory", "移除授权目录", "info", target?.name ?? uri);
  }

  async function handleVerifyDirectories() {
    const { valid } = await checkAuthorizedDirectories();
    saveAuthorizedDirectories(valid);
    setDirectories(valid);
    logAudit("directory", "校验授权目录", "info", `剩余 ${valid.length} 个有效目录`);
  }

  function handleRevokeAllAuthorizations() {
    const count = directories.length;
    saveAuthorizedDirectories([]);
    setDirectories([]);
    setSettings((previous) => ({
      ...previous,
      fileReadPolicy: "ask",
      fileWritePolicy: "ask",
    }));
    logAudit(
      "privacy",
      "撤销全部授权",
      "allowed",
      `清空 ${count} 个目录，读写策略重置为每次询问`,
    );
  }

  function handleArchiveConversation(id: string) {
    const target = conversations.find((conversation) => conversation.id === id);
    if (!target) return;
    if (generating?.conversationId === id) abortRef.current?.abort();
    const remaining = conversations
      .filter(
        (conversation) =>
          conversation.kind === target.kind &&
          !conversation.archived &&
          conversation.id !== id,
      )
      .sort((a, b) => b.updatedAt - a.updatedAt);
    let nextConversations = conversations.map((conversation) =>
      conversation.id === id ? { ...conversation, archived: true } : conversation,
    );
    let nextActive = activeByKind[target.kind];
    if (activeId === id) {
      if (remaining.length === 0) {
        const conversation = createConversationOfKind(target.kind);
        nextConversations = [conversation, ...nextConversations];
        nextActive = conversation.id;
      } else {
        nextActive = remaining[0].id;
      }
      setActiveByKind((previous) => ({ ...previous, [target.kind]: nextActive }));
      setMode(target.kind);
      setNearBottom(true);
    }
    setConversations(nextConversations);
  }

  function handleRestoreConversation(id: string) {
    const target = conversations.find((conversation) => conversation.id === id);
    if (!target) return;
    setConversations((previous) =>
      previous.map((conversation) =>
        conversation.id === id ? { ...conversation, archived: false } : conversation,
      ),
    );
    setActiveByKind((previous) => ({ ...previous, [target.kind]: id }));
    setMode(target.kind);
    setPageStack([]);
    setSidebarOpen(false);
    setNearBottom(true);
  }

  function handleDeleteMediaItem(id: string) {
    setMediaLibrary((previous) => previous.filter((item) => item.id !== id));
    setFileLibrary((previous) =>
      previous.map((item) =>
        item.id === id ? { ...item, source: "chat" as const } : item,
      ),
    );
  }

  function handleClearMediaLibrary() {
    setMediaLibrary([]);
    setFileLibrary((previous) =>
      previous.map((item) =>
        item.source === "media" ? { ...item, source: "chat" as const } : item,
      ),
    );
  }

  async function handleDeleteFile(item: FileLibraryItem) {
    const nativeId = item.nativeId ?? item.id;
    const matches = (file: ChatFile | MediaFile) => {
      const fileNativeId =
        "nativeId" in file && file.nativeId ? file.nativeId : file.id;
      return (
        fileNativeId === nativeId ||
        file.id === item.id ||
        (file.url && file.url === item.url)
      );
    };
    setMediaLibrary((previous) =>
      previous.filter(
        (entry) => entry.id !== item.id && !matches(entry.file),
      ),
    );
    setConversations((previous) =>
      previous.map((conversation) => {
        let changed = false;
        const messages = conversation.messages.map((message) => {
          const files = message.files?.filter((file) => !matches(file));
          const attachments = message.attachments?.filter(
            (file) => !matches(file),
          );
          const filesChanged =
            (files?.length ?? 0) !== (message.files?.length ?? 0);
          const attachmentsChanged =
            (attachments?.length ?? 0) !== (message.attachments?.length ?? 0);
          if (!filesChanged && !attachmentsChanged) return message;
          changed = true;
          return {
            ...message,
            ...(message.files ? { files } : {}),
            ...(message.attachments ? { attachments } : {}),
          };
        });
        const turns = conversation.turns.map((turn) => {
          const files = turn.files?.filter((file) => !matches(file));
          if ((files?.length ?? 0) === (turn.files?.length ?? 0)) return turn;
          changed = true;
          return { ...turn, files };
        });
        return changed
          ? { ...conversation, messages, turns }
          : conversation;
      }),
    );
    setFileLibrary((previous) => removeFileLibraryItem(previous, item.id));
    if (Capacitor.isNativePlatform() && item.nativeId) {
      try {
        await deleteNativeFile(item.nativeId);
      } catch {
        /* The native file may already be gone. */
      }
    }
  }

  async function handleCleanupCache() {
    if (!Capacitor.isNativePlatform()) {
      return { deleted: 0, freedBytes: 0 };
    }
    const keepIds = Array.from(
      new Set(
        fileLibrary
          .map((item) => item.nativeId ?? item.id)
          .filter((id) => /^(img|vid|gen)-/.test(id)),
      ),
    );
    return cleanupNativeMedia(keepIds);
  }

  function handleMediaCreated(item: {
    kind: "image" | "video";
    file: MediaFile;
    prompt?: string;
    note?: string;
    providerName?: string;
    modelId?: string;
    conversationId?: string;
    createdAt: number;
  }) {
    setMediaLibrary((previous) => {
      if (previous.some((entry) => entry.file.id === item.file.id)) return previous;
      const entry: MediaLibraryItem = {
        id: newId(),
        ...item,
      };
      return [entry, ...previous];
    });
  }

  function handlePickSuggestion(prompt: string) {
    if (!activeId) return;
    setDrafts((previous) => ({ ...previous, [activeId]: prompt }));
    focusComposer();
  }

  function handleModelChange(providerId: string, model: string) {
    if (providerId === settings.providerId && model === settings.model) return;
    logDiagnostic(
      "info",
      "model",
      `Model switch: ${settings.providerId}/${settings.model} -> ${providerId}/${model}`,
    );
    cancelActiveForModelSwitch();
    setSettings((previous) => ({ ...previous, providerId, model }));
  }

  function cancelActiveForModelSwitch() {
    if (!abortRef.current) return;
    if (skillSaveRequest) cancelSkillSave();
    logDiagnostic("info", "model", "Active generation cancelled due to model switch.");
    turnAllowedRef.current.clear();
    abortRef.current.abort();
  }

  function pushPage(next: OverlayPage, group?: SettingsGroup) {
    setSidebarOpen(true);
    pageSeqRef.current += 1;
    setPageStack((previous) => [
      ...previous,
      { id: pageSeqRef.current, page: next, settingsGroup: group },
    ]);
  }

  function closeTopPage() {
    setPageStack((previous) => previous.slice(0, -1));
  }

  function openSettings(group: SettingsGroup = "appearance") {
    pushPage("settings", group);
  }

  function handleFinishOnboarding() {
    saveOnboardingCompleted();
    saveLastSeenVersion(APP_VERSION);
    setShowOnboarding(false);
    setWhatsNewNotes([]);
    if (firstRunOnboardingRef.current) {
      firstRunOnboardingRef.current = false;
      markBeginnerGuidePending();
      setShowBeginnerGuide(true);
    }
  }

  function handleReplayOnboarding() {
    firstRunOnboardingRef.current = false;
    resetOnboarding();
    setWhatsNewNotes([]);
    setShowOnboarding(true);
  }

  function handleCloseBeginnerGuide() {
    saveBeginnerGuideSeen();
    setShowBeginnerGuide(false);
  }

  function handleCloseWhatsNew() {
    saveLastSeenVersion(APP_VERSION);
    setWhatsNewNotes([]);
  }

  function handleOpenProvidersFromOnboarding() {
    setPageStack([]);
    openSettings("models");
  }

  function handleModeChange(nextMode: AppMode) {
    if (nextMode === mode || mediaBusy) return;
    const fromIndex = MODE_ORDER.indexOf(mode);
    const toIndex = MODE_ORDER.indexOf(nextMode);
    setSidebarOpen(false);
    setPageEntry(toIndex > fromIndex ? "from-right" : "from-left");
    setMode(nextMode);
    if (modeEntryTimerRef.current !== null) {
      window.clearTimeout(modeEntryTimerRef.current);
    }
    modeEntryTimerRef.current = window.setTimeout(() => {
      modeEntryTimerRef.current = null;
      setPageEntry(null);
    }, 300);
  }

  function handleToggleTheme() {
    setSettings((previous) => {
      const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
      const dark =
        previous.theme === "dark" ||
        (previous.theme === "system" && prefersDark);
      return { ...previous, theme: dark ? "light" : "dark" };
    });
  }

  function handleToggleDesktopMode() {
    handleSettingsChange({ desktopMode: !settings.desktopMode });
  }

  function handleSettingsChange(patch: Partial<Settings>) {
    const modelChanged =
      (patch.providerId !== undefined && patch.providerId !== settings.providerId) ||
      (patch.model !== undefined && patch.model !== settings.model);
    if (modelChanged) {
      logDiagnostic(
        "info",
        "model",
        `Settings model change: ${patch.providerId ?? settings.providerId}/${patch.model ?? settings.model}`,
      );
      cancelActiveForModelSwitch();
    }
    if (
      typeof patch.desktopMode === "boolean" &&
      patch.desktopMode !== settings.desktopMode
    ) {
      if (viewportLocked) return;
      const nextSettings = { ...settings, ...patch };
      setSidebarOpen(false);
      setSettings(nextSettings);
      saveSettings(nextSettings);
      setViewportSwitching(true);
      applyViewportMode(nextSettings.desktopMode);
      // Tailwind responsive classes only react to a real layout width. The
      // viewport meta change takes effect on a fresh document, so reload
      // after persisting the choice instead of leaving the switch inert.
      window.setTimeout(() => window.location.reload(), 40);
      return;
    }
    setSettings((previous) => ({ ...previous, ...patch }));
  }

  function handleUpdateInfo(info: UpdateInfo) {
    setUpdateInfo(info);
    saveUpdateInfo(info);
  }

  function handleViewGenerating() {
    if (!generating) return;
    const target = conversations.find(
      (conversation) => conversation.id === generating.conversationId,
    );
    if (!target) return;
    setActiveByKind((previous) => ({ ...previous, [target.kind]: target.id }));
    if (target.kind !== mode) setMode(target.kind);
    setNearBottom(true);
  }

  function handleMediaNewConversation() {
    if (mediaBusy) return;
    const emptyActive =
      activeConversation &&
      activeConversation.kind === mode &&
      activeConversation.turns.length === 0;
    if (emptyActive) return;
    const conversation = createConversationOfKind(mode);
    setConversations((previous) => [conversation, ...previous]);
    setActiveByKind((previous) => ({ ...previous, [mode]: conversation.id }));
  }

  function updateConversationTurns(
    targetId: string,
    updater: (previous: MediaTurn[]) => MediaTurn[],
  ) {
    setConversations((previous) =>
      previous.map((conversation) => {
        if (conversation.id !== targetId) return conversation;
        const turns = updater(conversation.turns ?? []);
        let title = conversation.title;
        if (
          !title ||
          title === "新对话" ||
          title === "新的生图对话" ||
          title === "新的生视频对话"
        ) {
          const firstUser = turns.find(
            (turn) => turn.role === "user" && turn.text?.trim(),
          );
          if (firstUser?.text) title = titleFromText(firstUser.text);
        }
        return { ...conversation, turns, title, updatedAt: Date.now() };
      }),
    );
  }

  function clearSwipeTimer() {
    if (swipeTimerRef.current !== null) {
      window.clearTimeout(swipeTimerRef.current);
      swipeTimerRef.current = null;
    }
  }

  function clearModeEntryTimer() {
    if (modeEntryTimerRef.current !== null) {
      window.clearTimeout(modeEntryTimerRef.current);
      modeEntryTimerRef.current = null;
    }
  }

  function settleDrawerDrag(opened: boolean) {
    const aside = sidebarAsideRef.current;
    const overlay = sidebarOverlayRef.current;
    if (aside) {
      aside.style.transition = "transform 240ms cubic-bezier(0.22, 1, 0.36, 1)";
      aside.style.transform = opened ? "translateX(0px)" : "translateX(-100%)";
    }
    if (overlay) {
      overlay.style.transition = "opacity 200ms ease-out";
      overlay.style.opacity = opened ? "1" : "0";
    }
    clearSwipeTimer();
    swipeTimerRef.current = window.setTimeout(() => {
      swipeTimerRef.current = null;
      if (aside) {
        aside.style.removeProperty("transition");
        aside.style.removeProperty("transform");
        aside.style.removeProperty("will-change");
      }
      if (overlay) {
        overlay.style.removeProperty("transition");
        overlay.style.removeProperty("opacity");
        overlay.style.removeProperty("pointer-events");
      }
    }, 260);
  }

  function snapPageBack() {
    const wrapper = pageMotionRef.current;
    const indicator = modeIndicatorRef.current;
    if (wrapper) {
      wrapper.style.transition =
        "transform 260ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms ease-out";
      wrapper.style.transform = "translateX(0px)";
      wrapper.style.opacity = "1";
    }
    if (indicator) {
      const unit = indicator.getBoundingClientRect().width || 1;
      indicator.style.transition =
        "transform 260ms cubic-bezier(0.22, 1, 0.36, 1)";
      indicator.style.transform = `translateX(${MODE_ORDER.indexOf(mode) * unit}px)`;
    }
    clearSwipeTimer();
    swipeTimerRef.current = window.setTimeout(() => {
      swipeTimerRef.current = null;
      if (wrapper) {
        wrapper.style.removeProperty("transition");
        wrapper.style.removeProperty("transform");
        wrapper.style.removeProperty("opacity");
        wrapper.style.removeProperty("will-change");
        wrapper.style.removeProperty("animation");
      }
      if (indicator) {
        indicator.style.removeProperty("transition");
        indicator.style.removeProperty("will-change");
      }
    }, 280);
  }

  useHorizontalSwipe({
    enabled: hydrated && !isDesktop && page === null,
    targetRef: mainRef,
    insets: gestureInsets,
    onSwipeStart: (info) => {
      clearSwipeTimer();
      gestureDragRef.current = null;
      const direction = info.direction;
      const currentIndex = MODE_ORDER.indexOf(mode);
      let kind: "drawer" | "page" = "page";
      if (direction === "right") {
        const width = window.innerWidth;
        const leftBand = Math.min(
          96,
          Math.max(56, Math.round(width * 0.2)),
        );
        const startedInLeftBand = info.startX - gestureInsets.left <= leftBand;
        if (mode === "chat" || startedInLeftBand) {
          kind = "drawer";
        } else if (mediaBusy || currentIndex <= 0) {
          return;
        }
      } else if (mediaBusy || currentIndex >= MODE_ORDER.length - 1) {
        return;
      }

      if (kind === "drawer") {
        const aside = sidebarAsideRef.current;
        if (!aside) return;
        const width = aside.offsetWidth || 288;
        gestureDragRef.current = { kind, direction, width };
        aside.style.transition = "none";
        aside.style.willChange = "transform";
        const overlay = sidebarOverlayRef.current;
        if (overlay) {
          overlay.style.transition = "none";
          overlay.style.pointerEvents = "auto";
        }
        return;
      }

      clearModeEntryTimer();
      setPageEntry(null);
      const wrapper = pageMotionRef.current;
      if (wrapper) {
        wrapper.style.transition = "none";
        wrapper.style.animation = "none";
        wrapper.style.willChange = "transform, opacity";
        wrapper.style.transform = "translateX(0px)";
        wrapper.style.opacity = "1";
      }
      const indicator = modeIndicatorRef.current;
      if (indicator) {
        indicator.style.transition = "none";
        indicator.style.willChange = "transform";
      }
      gestureDragRef.current = {
        kind,
        direction,
        width: window.innerWidth,
      };
    },
    onSwipeMove: (info) => {
      const drag = gestureDragRef.current;
      if (!drag) return;
      if (drag.kind === "drawer") {
        const aside = sidebarAsideRef.current;
        if (!aside) return;
        const offset = Math.min(
          0,
          Math.max(-drag.width, info.deltaX - drag.width),
        );
        aside.style.transform = `translateX(${offset}px)`;
        const overlay = sidebarOverlayRef.current;
        if (overlay) {
          overlay.style.opacity = String(
            Math.max(0, (offset + drag.width) / drag.width),
          );
        }
        return;
      }
      const wrapper = pageMotionRef.current;
      if (wrapper) {
        const dx =
          drag.direction === "left"
            ? Math.max(-drag.width, Math.min(0, info.deltaX))
            : Math.min(drag.width, Math.max(0, info.deltaX));
        wrapper.style.transform = `translateX(${dx}px)`;
        wrapper.style.opacity = String(
          Math.max(0.72, 1 - Math.abs(dx) / (drag.width * 2.2)),
        );
      }
      const indicator = modeIndicatorRef.current;
      if (indicator) {
        const unit = indicator.getBoundingClientRect().width || 1;
        const index = MODE_ORDER.indexOf(mode);
        // Dragging content left brings in the next (right-hand) tab, so the
        // indicator moves right by the same fraction of its own width.
        const raw = index - info.deltaX / drag.width;
        const clamped = Math.max(
          0,
          Math.min(MODE_ORDER.length - 1, raw),
        );
        indicator.style.transform = `translateX(${clamped * unit}px)`;
      }
    },
    onSwipeEnd: (info) => {
      const drag = gestureDragRef.current;
      gestureDragRef.current = null;
      if (!drag) return;
      if (drag.kind === "drawer") {
        const opening = info.committed && info.direction === "right";
        if (opening) setSidebarOpen(true);
        settleDrawerDrag(opening);
        return;
      }
      const wrapper = pageMotionRef.current;
      const indicator = modeIndicatorRef.current;
      const currentIndex = MODE_ORDER.indexOf(mode);
      const targetIndex =
        currentIndex + (drag.direction === "left" ? 1 : -1);
      const committed =
        info.committed &&
        targetIndex >= 0 &&
        targetIndex < MODE_ORDER.length &&
        !mediaBusy;
      if (!committed) {
        snapPageBack();
        return;
      }
      const nextMode = MODE_ORDER[targetIndex];
      if (wrapper) {
        wrapper.style.transition =
          "transform 140ms cubic-bezier(0.4, 0, 0.2, 1), opacity 140ms ease-out";
        wrapper.style.transform = `translateX(${
          drag.direction === "left" ? -drag.width : drag.width
        }px)`;
        wrapper.style.opacity = "0.55";
      }
      if (indicator) {
        const unit = indicator.getBoundingClientRect().width || 1;
        indicator.style.transition =
          "transform 320ms cubic-bezier(0.22, 1, 0.36, 1)";
        indicator.style.transform = `translateX(${targetIndex * unit}px)`;
      }
      clearSwipeTimer();
      swipeTimerRef.current = window.setTimeout(() => {
        swipeTimerRef.current = null;
        setSidebarOpen(false);
        setPageEntry(drag.direction === "left" ? "from-right" : "from-left");
        setMode(nextMode);
        clearModeEntryTimer();
        modeEntryTimerRef.current = window.setTimeout(() => {
          modeEntryTimerRef.current = null;
          setPageEntry(null);
        }, 300);
        clearSwipeTimer();
        swipeTimerRef.current = window.setTimeout(() => {
          swipeTimerRef.current = null;
          if (indicator) {
            indicator.style.removeProperty("transition");
            indicator.style.removeProperty("will-change");
          }
        }, 120);
      }, 130);
    },
    onSwipeCancel: () => {
      const drag = gestureDragRef.current;
      gestureDragRef.current = null;
      if (!drag) return;
      if (drag.kind === "drawer") {
        settleDrawerDrag(false);
      } else {
        snapPageBack();
      }
    },
  });

  // --- render --------------------------------------------------------------
  if (!hydrated) {
    return (
      <div className="flex h-dvh items-center justify-center bg-canvas">
        <div className="flex flex-col items-center gap-3">
          <LogoMark size="lg" />
          <p className="text-sm text-muted">正在载入 Lume…</p>
        </div>
      </div>
    );
  }

  if (!activeConversation) {
    return (
      <div className="flex h-dvh items-center justify-center bg-canvas">
        <p className="text-sm text-muted">正在准备会话…</p>
      </div>
    );
  }

  const deleteTarget = deleteId
    ? conversations.find((conversation) => conversation.id === deleteId)
    : null;
  const otherGenerating = generating
    ? conversations.find((conversation) => conversation.id === generating.conversationId)
    : null;

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-canvas text-ink antialiased">
      <Sidebar
        conversations={conversations}
        activeId={activeId}
        open={sidebarOpen}
        isDesktop={isDesktop}
        busy={busy || mediaBusy}
        generatingConversationId={generating?.conversationId ?? null}
        theme={settings.theme}
        desktopMode={settings.desktopMode}
        desktopDisabled={viewportLocked}
        privacyMode={Boolean(settings.privacyMode)}
        updateAvailable={updateAvailable}
        gestureInsets={gestureInsets}
        asideRef={sidebarAsideRef}
        overlayRef={sidebarOverlayRef}
        onClose={() => setSidebarOpen(false)}
        onSelect={handleSelectConversation}
        onNewChat={handleNewChat}
        onRename={handleRename}
        onRequestDelete={setDeleteId}
        onArchive={handleArchiveConversation}
        onTogglePin={handleTogglePin}
        onSetTags={handleSetTags}
        onBatchArchive={handleBatchArchive}
        onBatchDelete={handleBatchDelete}
        onOpenPage={(target) => pushPage(target)}
        onOpenSettings={(group) => openSettings(group ?? "appearance")}
        onToggleTheme={handleToggleTheme}
        onToggleDesktopMode={handleToggleDesktopMode}
      />

      <main
        ref={mainRef}
        className={`relative flex min-w-0 flex-1 flex-col${
          !isDesktop ? " touch-pan-y" : ""
        }`}
        aria-busy={busy || mediaBusy}
      >
        <TopBar
          title={
            settings.privacyMode
              ? "隐藏的会话"
              : mode === "chat"
              ? activeConversation.title || "新对话"
              : mode === "image"
                ? "生图"
                : "生视频"
          }
          showMenu
          onOpenSidebar={() => setSidebarOpen(true)}
        />

        <ModeTabs
          mode={mode}
          onChange={handleModeChange}
          disabled={mediaBusy}
          indicatorRef={modeIndicatorRef}
        />

        <div
          ref={pageMotionRef}
          key={mode}
          className={`flex min-h-0 flex-1 flex-col ${
            pageEntry === "from-right"
              ? "lume-page-enter-from-right"
              : pageEntry === "from-left"
                ? "lume-page-enter-from-left"
                : ""
          }`}
        >
        {mode === "chat" ? (
          <>
        {modelsError ? (
          <div
            role="alert"
            className="flex items-start gap-3 border-b border-danger/20 bg-danger/[0.05] px-4 py-2.5 text-xs leading-5 text-danger sm:px-6"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p className="min-w-0 flex-1">无法读取模型配置：{modelsError}</p>
            <button
              type="button"
              onClick={() => void refreshModels()}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2 py-1 font-medium transition hover:bg-danger/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              重试
            </button>
          </div>
        ) : !modelsLoading && modelsInfo && !modelsInfo.configured ? (
          <div
            role="status"
            className="flex flex-wrap items-center gap-2 border-b border-amber-500/20 bg-amber-500/[0.06] px-4 py-2.5 text-xs leading-5 text-amber-700 dark:text-amber-300 sm:px-6"
          >
            <span className="min-w-0 flex-1">
              还没有添加服务商。可以在设置里填写 GPT、Grok 等接口的地址、API Key 和模型。
            </span>
            <button
              type="button"
              onClick={() => openSettings("models")}
              className="shrink-0 rounded-lg px-2.5 py-1 font-medium text-amber-800 underline underline-offset-2 transition hover:bg-amber-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 dark:text-amber-200"
            >
              添加服务商
            </button>
          </div>
        ) : null}

        {skillNotice ? (
          <div
            role="status"
            className="flex items-center gap-2 border-b border-accent/20 bg-accent-soft px-4 py-2 text-xs leading-5 text-accent sm:px-6"
          >
            {summarizingSkillId ? (
              <LoaderCircle className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
            ) : (
              <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
            <span className="min-w-0 flex-1">{skillNotice}</span>
          </div>
        ) : null}

        <div className="relative min-h-0 flex-1 overflow-hidden">
          <div
            ref={scrollRef}
            onScroll={handleScroll}
            role="region"
            aria-label="聊天消息"
            className="h-full overflow-y-auto overscroll-contain"
          >
            <div
              ref={contentRef}
              className="min-h-full"
            >
              {activeMessages.length > 0 ? (
                <MessageList
                  key={activeId}
                  messages={activeMessages}
                  conversationTitle={activeConversation.title}
                  busy={busy}
                  scrollRef={scrollRef}
                  onRegenerate={handleRegenerate}
                  onEditSubmit={handleEditSubmit}
                  onContinue={handleContinueMessage}
                  onBranch={handleBranchMessage}
                  onSummarizeSkill={handleSummarizeSkill}
                  summarizingSkillId={summarizingSkillId}
                />
              ) : (
                <EmptyState onPick={handlePickSuggestion} />
              )}
            </div>
          </div>
          {!nearBottom && activeMessages.length > 0 && (
            <button
              type="button"
              onClick={scrollToBottom}
              aria-label="滚动到最新消息"
              className="absolute bottom-4 left-1/2 z-10 grid h-9 w-9 -translate-x-1/2 place-items-center rounded-full border border-line bg-surface text-muted shadow-lift transition hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <ArrowDown className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="mx-auto flex w-full max-w-3xl items-center gap-2 px-4 pb-1.5 text-[11px] text-faint sm:px-6">
          <span className="shrink-0">
            上下文 {formatTokenCount(contextUsage.usedTokens)} /{" "}
            {formatTokenCount(contextWindowTokens)}
          </span>
          <div className="h-1 min-w-0 flex-1 overflow-hidden rounded-full bg-line/70">
            <div
              className={
                contextUsage.percent >= COMPACT_TRIGGER_RATIO * 100
                  ? "h-full rounded-full bg-amber-500 transition-[width]"
                  : "h-full rounded-full bg-accent/60 transition-[width]"
              }
              style={{ width: `${Math.max(1, contextUsage.percent)}%` }}
            />
          </div>
          {(activeConversation.compactedCount ?? 0) > 0 ? (
            <span className="shrink-0" title="更早的消息已压缩为摘要">
              已摘要 {activeConversation.compactedCount}
            </span>
          ) : null}
          {historyTruncated ? (
            <span className="shrink-0 text-amber-600">已截断</span>
          ) : null}
          <button
            type="button"
            onClick={() => void handleCompactContext()}
            disabled={busy || compacting || !canChat}
            aria-label="压缩上下文"
            title="将较早的消息压缩为摘要"
            className="shrink-0 rounded-lg px-2 py-1 font-medium text-accent transition hover:bg-accent-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50"
          >
            {compacting ? "压缩中…" : "压缩"}
          </button>
        </div>

        <Composer
          value={activeDraft}
          onChange={(value) => setDrafts((previous) => ({ ...previous, [activeId]: value }))}
          onSend={handleSend}
          onStop={handleStop}
          disabled={!canChat}
          activeGenerating={activeGenerating}
          blockedByOther={busy && !activeGenerating}
          otherConversationTitle={otherGenerating?.title}
          onViewGenerating={handleViewGenerating}
          attachments={activeAttachments}
          uploadingAttachments={activeAttachmentUploads}
            attachmentError={activeAttachmentError}
            onAddAttachments={handleAddAttachments}
            onPickAttachments={
              Capacitor.isNativePlatform() ? handlePickAttachments : undefined
            }
            onRemoveAttachment={handleRemoveAttachment}
          skillSelector={
            <button
              type="button"
              onClick={() => setSkillPickerOpen(true)}
              disabled={mediaBusy}
              aria-label="选择对话技能"
              title="选择当前对话使用的技能"
              className={
                activeSelectedSkills.length > 0
                  ? "inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-accent-soft px-2 text-xs font-medium text-accent transition hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50"
                  : "inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-2 text-xs text-muted transition hover:bg-black/5 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50 dark:hover:bg-white/[0.08]"
              }
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="whitespace-nowrap">
                {activeSelectedSkills.length > 0
                  ? `技能 ${activeSelectedSkills.length}`
                  : "技能"}
              </span>
            </button>
          }
          modelSelector={
            <ModelSelect
              id="lume-model"
              providers={modelsInfo?.providers ?? []}
              providerId={selectedModel?.providerId ?? ""}
              model={selectedModel?.model ?? ""}
              onChange={handleModelChange}
              disabled={modelsLoading || mediaBusy}
              placeholder={modelsLoading ? "加载模型中…" : "未配置模型"}
              ariaLabel="选择模型"
              className="h-8 w-full px-2.5 text-[11px] font-medium"
            />
          }
          reasoningSelector={
            <Select
              value={reasoningEffort}
              options={REASONING_EFFORT_OPTIONS.map((option) => ({
                value: option.value,
                label: `推理：${option.label}`,
                description: option.description,
                disabled: option.value !== "auto" && !reasoningSupported,
              }))}
              onChange={(value) => {
                if (isReasoningEffort(value)) {
                  setSettings((previous) => ({ ...previous, reasoningEffort: value }));
                }
              }}
              disabled={modelsLoading || mediaBusy || !selectedModel}
              ariaLabel="选择推理强度"
              title="推理强度"
              className="h-8 w-full px-2 text-[11px] font-medium"
            />
          }
        />
          </>
        ) : (
          <MediaStudio
            key={mode}
            mode={mode === "video" ? "video" : "image"}
            models={mediaInfo}
            loadingModels={mediaLoading}
            modelsError={mediaError}
            onRetryModels={() => {
              void refreshMediaModels();
            }}
            onOpenSettings={() => openSettings("models")}
            chatModel={selectedModel}
            chatTemperature={settings.temperature}
            onBusyChange={setMediaBusy}
            imageTimeoutSec={settings.imageTimeoutSec}
            conversationId={activeConversation.id}
            turns={activeTurns}
            onTurnsChange={(updater) =>
              updateConversationTurns(activeConversation.id, updater)
            }
            onNewConversation={handleMediaNewConversation}
            onOpenHistory={() => setSidebarOpen(true)}
            conversationCount={
              conversations.filter(
                (conversation) => conversation.kind === mode && !conversation.archived,
              ).length
            }
            onMediaCreated={handleMediaCreated}
          />
        )}
        </div>
      </main>

      <div className="sr-only" role="status" aria-live="polite">
        {liveStatus}
      </div>

      {pageStack.map((layer, index) =>
        layer.page === "settings" ? (
          <SettingsPage
            key={layer.id}
            zIndex={60 + index * 2}
            onClose={closeTopPage}
            initialGroup={layer.settingsGroup ?? "appearance"}
            settings={settings}
            onChange={handleSettingsChange}
            modelsInfo={modelsInfo}
            loadingModels={modelsLoading}
            isDesktop={isDesktop}
            viewportLocked={viewportLocked}
            updateInfo={updateInfo}
            updateAvailable={updateAvailable}
            onUpdateInfo={handleUpdateInfo}
            onProvidersChanged={() => {
              void refreshModels();
              void refreshMediaModels();
            }}
            conversations={conversations}
            mediaLibrary={mediaLibrary}
            skillsCount={skills.length}
            onOpenSkills={() => pushPage("skills")}
            onRestoreConversation={handleRestoreConversation}
            onDeleteConversation={removeConversation}
            onDeleteMediaItem={handleDeleteMediaItem}
            onClearMediaLibrary={handleClearMediaLibrary}
            directories={directories}
            onPickDirectory={handlePickDirectory}
            onRemoveDirectory={handleRemoveDirectory}
            onVerifyDirectories={handleVerifyDirectories}
            onRevokeAllAuthorizations={handleRevokeAllAuthorizations}
            onReplayOnboarding={handleReplayOnboarding}
            onOpenGuide={() => pushPage("guide")}
            onExportBackup={handleExportBackup}
            onImportBackup={handleImportBackup}
          />
        ) : layer.page === "plugins" ? (
          <PluginsPage
            key={layer.id}
            zIndex={60 + index * 2}
            onClose={closeTopPage}
          />
        ) : layer.page === "files" ? (
          <FileCenterPage
            key={layer.id}
            zIndex={60 + index * 2}
            items={fileLibrary}
            onClose={closeTopPage}
            onDeleteFile={handleDeleteFile}
            onCleanupCache={handleCleanupCache}
          />
        ) : layer.page === "guide" ? (
          <BeginnerGuidePage
            key={layer.id}
            zIndex={60 + index * 2}
            onClose={closeTopPage}
          />
        ) : (
          <SkillsPage
            key={layer.id}
            zIndex={60 + index * 2}
            skills={skills}
            modelsInfo={modelsInfo}
            onChange={setSkills}
            onClose={closeTopPage}
          />
        ),
      )}

      <Modal
        open={deleteId !== null}
        title="删除会话"
        onClose={() => setDeleteId(null)}
      >
        <div className="px-5 py-5">
          <p className="text-sm leading-6 text-ink">
            确定要删除「{deleteTarget?.title || "这个会话"}」吗？
          </p>
          <p className="mt-1 text-xs leading-5 text-muted">
            会话内容和本地记录会被移除，这个操作无法恢复。
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setDeleteId(null)}
              className="rounded-xl px-3.5 py-2 text-sm font-medium text-muted transition hover:bg-black/5 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:hover:bg-white/[0.06]"
            >
              取消
            </button>
            <button
              type="button"
              onClick={handleDeleteConfirm}
              className="rounded-xl bg-danger px-3.5 py-2 text-sm font-medium text-white transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
            >
              删除
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        open={permissionRequest !== null}
        title="允许工具操作？"
        onClose={() => answerPermission("deny")}
      >
        {permissionRequest ? (
          <div className="px-5 py-5">
            <p className="text-sm leading-6 text-ink">
              模型想要执行「{describeToolCall(
                permissionRequest.toolName,
                (() => {
                  try {
                    return parseToolArguments(permissionRequest.arguments);
                  } catch {
                    return {};
                  }
                })(),
              ).title}」。
            </p>
            <ul className="mt-3 space-y-2">
              {permissionRequest.needs.map((need) => (
                <li
                  key={`${need.category}:${need.directory}`}
                  className="rounded-xl border border-line/70 bg-canvas px-3 py-2 text-xs leading-5 text-muted"
                >
                  <span className="font-medium text-ink">
                    {need.category === "read" ? "读取" : "写入"}
                  </span>
                  ：{need.label}
                  <span className="mt-1 block truncate text-[10px] text-faint">
                    {findAuthorizedDirectory(directories, need.directory)?.name ?? need.directory}
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-[11px] leading-5 text-faint">
              「本轮允许」会在本次回答的后续同类（读取或写入）工具调用中沿用，直到你发送下一条消息。
            </p>
            <div className="mt-4 flex items-center gap-2">
              <input
                value={permissionDraft}
                onChange={(event) => setPermissionDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (
                    event.key === "Enter" &&
                    !event.nativeEvent.isComposing &&
                    permissionDraft.trim()
                  ) {
                    event.preventDefault();
                    handlePermissionInterject(permissionDraft);
                  }
                }}
                placeholder="或输入新消息插话，打断当前操作…"
                aria-label="插话内容"
                className="h-9 min-w-0 flex-1 rounded-xl border border-line bg-canvas px-3 text-xs text-ink outline-none placeholder:text-faint focus:border-accent"
              />
              <button
                type="button"
                disabled={!permissionDraft.trim() || !canChat}
                onClick={() => handlePermissionInterject(permissionDraft)}
                className="h-9 shrink-0 rounded-xl bg-accent px-3 text-xs font-medium text-white transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-40"
              >
                插话
              </button>
            </div>
            <div className="mt-5 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handlePermissionStop}
                className="w-full rounded-xl px-3 py-2 text-sm font-medium text-danger transition hover:bg-danger/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                停止生成
              </button>
              <button
                type="button"
                onClick={() => answerPermission("deny")}
                className="w-full rounded-xl px-3 py-2 text-sm font-medium text-muted transition hover:bg-black/5 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:hover:bg-white/[0.06]"
              >
                拒绝
              </button>
              <button
                type="button"
                onClick={() => answerPermission("once")}
                className="w-full rounded-xl border border-line px-3 py-2 text-sm font-medium text-ink transition hover:bg-black/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:hover:bg-white/[0.06]"
              >
                仅本次允许
              </button>
              <button
                type="button"
                onClick={() => answerPermission("turn")}
                className="w-full rounded-xl bg-accent px-3 py-2 text-sm font-medium text-white transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                本轮允许
              </button>
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={skillPickerOpen}
        title="对话技能"
        onClose={() => setSkillPickerOpen(false)}
      >
        <div className="px-5 py-4">
          <p className="text-xs leading-5 text-muted">
            勾选参与当前对话的技能；在消息开头输入 /技能名 可临时指定，消息包含技能关键词时也会自动触发。
          </p>
          {skills.length > 0 ? (
            <div className="mt-3 max-h-72 space-y-2 overflow-y-auto pr-1">
              {skills.map((skill) => {
                const checked = (activeConversation?.skillIds ?? []).includes(skill.id);
                return (
                  <label
                    key={skill.id}
                    className={
                      skill.enabled
                        ? "flex cursor-pointer items-start gap-2.5 rounded-xl border border-line/70 bg-canvas px-3 py-2.5 transition hover:border-accent/40"
                        : "flex cursor-not-allowed items-start gap-2.5 rounded-xl border border-line/50 bg-canvas/50 px-3 py-2.5 opacity-60"
                    }
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={!skill.enabled}
                      onChange={() => toggleConversationSkill(skill.id)}
                      className="mt-0.5 h-4 w-4 shrink-0 accent-[rgb(var(--accent))]"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-medium text-ink">{skill.name}</span>
                        {!skill.enabled ? (
                          <span className="rounded-full bg-black/5 px-1.5 py-0.5 text-[10px] text-muted dark:bg-white/10">
                            已停用
                          </span>
                        ) : null}
                      </span>
                      {skill.description ? (
                        <span className="mt-0.5 block text-xs leading-5 text-muted">
                          {skill.description}
                        </span>
                      ) : null}
                      {skill.keywords.length > 0 ? (
                        <span className="mt-1 block text-[10px] text-faint">
                          关键词：{skill.keywords.join("、")}
                        </span>
                      ) : null}
                    </span>
                  </label>
                );
              })}
            </div>
          ) : (
            <p className="mt-4 rounded-xl border border-dashed border-line px-3 py-5 text-center text-xs text-muted">
              还没有技能。可以在「技能」页新建，或在助手回复下方点击「总结为技能」。
            </p>
          )}
          <div className="mt-4 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                setSkillPickerOpen(false);
                pushPage("skills");
              }}
              className="rounded-xl px-3 py-2 text-sm font-medium text-accent transition hover:bg-accent-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              管理技能
            </button>
            <button
              type="button"
              onClick={() => setSkillPickerOpen(false)}
              className="rounded-xl bg-accent px-3.5 py-2 text-sm font-medium text-white transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              完成
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        open={skillSaveRequest !== null}
        title="保存技能"
        onClose={cancelSkillSave}
      >
        <div className="max-h-[80dvh] overflow-y-auto px-5 py-4">
          <p className="text-xs leading-5 text-muted">
            {skillSaveRequest?.callId
              ? "模型请求把下面的内容保存为技能。请检查名称、简介、关键词与提示词，确认后才会加入技能栏。"
              : "模型已总结出一份技能草稿。请检查并调整后保存到技能栏。"}
          </p>
          <label className="mt-3 block text-xs font-medium text-muted">
            技能名称
            <input
              value={skillDraft.name}
              onChange={(event) =>
                setSkillDraft((previous) => ({ ...previous, name: event.target.value }))
              }
              maxLength={40}
              className="mt-1 h-10 w-full rounded-xl border border-line bg-canvas px-3 text-sm text-ink outline-none focus:border-accent"
            />
          </label>
          <label className="mt-3 block text-xs font-medium text-muted">
            简介（可选）
            <input
              value={skillDraft.description}
              onChange={(event) =>
                setSkillDraft((previous) => ({
                  ...previous,
                  description: event.target.value,
                }))
              }
              maxLength={200}
              className="mt-1 h-10 w-full rounded-xl border border-line bg-canvas px-3 text-sm text-ink outline-none focus:border-accent"
            />
          </label>
          <label className="mt-3 block text-xs font-medium text-muted">
            触发关键词（可选，用逗号分隔）
            <input
              value={skillDraftKeywords}
              onChange={(event) => setSkillDraftKeywords(event.target.value)}
              placeholder="例如：翻译、译成"
              className="mt-1 h-10 w-full rounded-xl border border-line bg-canvas px-3 text-sm text-ink outline-none placeholder:text-faint focus:border-accent"
            />
          </label>
          <label className="mt-3 block text-xs font-medium text-muted">
            技能提示词
            <textarea
              value={skillDraft.prompt}
              onChange={(event) =>
                setSkillDraft((previous) => ({
                  ...previous,
                  prompt: event.target.value,
                }))
              }
              rows={8}
              maxLength={8000}
              className="mt-1 w-full resize-y rounded-xl border border-line bg-canvas px-3 py-2 text-sm leading-6 text-ink outline-none focus:border-accent"
            />
          </label>
          {skillSaveError ? (
            <p
              role="alert"
              className="mt-2 rounded-xl border border-danger/25 bg-danger/[0.05] px-3 py-2 text-xs leading-5 text-danger"
            >
              {skillSaveError}
            </p>
          ) : null}
          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={cancelSkillSave}
              className="rounded-xl px-3.5 py-2 text-sm font-medium text-muted transition hover:bg-black/5 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:hover:bg-white/[0.06]"
            >
              取消
            </button>
            <button
              type="button"
              onClick={confirmSkillSave}
              className="rounded-xl bg-accent px-3.5 py-2 text-sm font-medium text-white transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              保存到技能栏
            </button>
          </div>
        </div>
      </Modal>

      {showOnboarding ? (
        <Onboarding
          hasProvider={Boolean(modelsInfo?.configured)}
          providerLabel={
            selectedModel
              ? `${
                  modelsInfo?.providers.find((provider) => provider.id === settings.providerId)
                    ?.name ?? settings.providerId
                } / ${selectedModel.modelLabel}`
              : undefined
          }
          onOpenProviders={handleOpenProvidersFromOnboarding}
          onFinish={handleFinishOnboarding}
        />
      ) : null}
      <WhatsNewModal
        open={whatsNewNotes.length > 0}
        notes={whatsNewNotes}
        onClose={handleCloseWhatsNew}
      />
      {showBeginnerGuide && !showOnboarding ? (
        <BeginnerGuidePage
          onClose={handleCloseBeginnerGuide}
          zIndex={130}
        />
      ) : null}
    </div>
  );
}
