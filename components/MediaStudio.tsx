"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Clapperboard,
  Download,
  History as HistoryIcon,
  ImageIcon,
  LoaderCircle,
  Plus,
  RefreshCw,
  Sparkles,
  Square,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { clsx } from "clsx";

import { Modal } from "@/components/Modal";
import { ModelSelect } from "@/components/ModelSelect";
import { useBackHandler } from "@/lib/client/back";
import { streamChat } from "@/lib/client/chat";
import { CLIENT_CONFIG } from "@/lib/client/config";
import { LumeFiles, readMediaDataUrl, toMediaFile } from "@/lib/client/files";
import {
  generateImages,
  getVideoStatus,
  saveMediaToDownloads,
  submitVideo,
  submitVideoEdit,
  type ImageGenerationInput,
  type VideoSubmitInput,
} from "@/lib/client/media-service";
import { newId } from "@/lib/client/storage";
import type { SelectedModel } from "@/lib/model-selection";
import type {
  MediaFile,
  MediaModelsResponse,
  MediaModelOption,
  MediaSelection,
} from "@/lib/types";

type StudioMode = "image" | "video";
type VideoSourceMode = "text" | "frames" | "references";

interface MediaStudioProps {
  mode: StudioMode;
  models: MediaModelsResponse | null;
  loadingModels: boolean;
  modelsError: string;
  onRetryModels: () => void;
  onOpenSettings: () => void;
  chatModel: SelectedModel | null;
  chatTemperature?: number;
  imageTimeoutSec?: number;
  onBusyChange: (busy: boolean) => void;
}

interface UploadedImage {
  id: string;
  name: string;
  dataUrl: string;
  bytes: number;
  thumbnail?: string;
}

interface MediaTurnReference {
  id?: string;
  url: string;
  fullUrl?: string;
  name?: string;
  label?: string;
}

interface MediaParams {
  aspect: string;
  size: string;
  quality: string;
  resolution: string;
  n: number;
  duration: number;
}

interface MediaTurn {
  id: string;
  role: "user" | "assistant";
  createdAt: number;
  text?: string;
  prompt?: string;
  files?: MediaFile[];
  providerName?: string;
  modelId?: string;
  error?: string;
  note?: string;
  refCount?: number;
  referenceImages?: MediaTurnReference[];
}

interface MediaConversation {
  id: string;
  createdAt: number;
  updatedAt: number;
  turns: MediaTurn[];
}

interface StoredStudioState {
  version: 2;
  conversations: MediaConversation[];
  activeConversationId: string;
  selection: MediaSelection | null;
  params: Partial<MediaParams>;
  assist: boolean;
  continuePrevious: boolean;
  videoSource: VideoSourceMode;
  paramsCollapsed: boolean;
}

interface PromptOptimization {
  prompt: string;
  warning?: string;
}

const MAX_UPLOAD_BYTES = 12 * 1024 * 1024;
const VIDEO_POLL_MS = 4000;

const IMAGE_PROMPT_ENGINEER = `你是 Lume 的图片提示词编辑。你只写提示词，不负责实际生图。把用户的最新要求改写成一条完整、具体、可以直接交给图片生成模型的提示词。保留用户指定的主体、风格、画面文字和本次修改意图；如果这次是在修改上一张图片，保留未被要求改变的部分，并突出本次修改。不要解释，不要用 Markdown，不要加引号或代码块，只输出最终提示词。使用用户的语言回复。`;

const VIDEO_PROMPT_ENGINEER = `你是 Lume 的视频提示词编辑。你只写提示词，不负责实际生视频。把用户的最新要求改写成一条完整、具体、可以直接交给视频生成模型的提示词，描述主体动作、镜头运动、场景、光线和节奏。保留用户指定的内容、风格和本次修改意图；如果这次是在修改上一段视频，保留未被要求改变的部分，并突出本次修改。不要解释，不要用 Markdown，不要加引号或代码块，只输出最终提示词。使用用户的语言回复。`;

const VIDEO_EDIT_PROMPT_ENGINEER = `你是 Lume 的视频编辑提示词编辑。你只写提示词，不负责实际编辑。用户会修改上一段视频，请把用户的最新要求改写成一条具体的视频编辑指令：明确指出需要改变的内容，同时尽量保留未要求改变的主体、场景、光线和镜头连续性。输出视频会继承原视频的时长、比例和清晰度，不要要求改变这些参数。不要解释，不要用 Markdown，不要加引号或代码块，只输出最终提示词。使用用户的语言回复。`;

const VIDEO_REFERENCE_PROMPT_ENGINEER = `你是 Lume 的参考图视频提示词编辑。用户会用一张或多张参考图来引入人物、物体、服装或场景，而不是把参考图锁成首帧。请遵循本轮给出的参考图编号/标记写法（例如 <IMAGE_0> 或“参考图1”）；如果用户提到了这些参考图，请保留并正确使用相应的标记。请把用户要求改写成完整的视频提示词，描述主体动作、镜头运动、场景、光线和节奏。只输出最终提示词，不要解释，不要用 Markdown，不要加引号或代码块。使用用户的语言回复。`;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function emptyParams(): MediaParams {
  return {
    aspect: "",
    size: "",
    quality: "",
    resolution: "",
    n: 1,
    duration: 5,
  };
}

function defaultParams(spec: MediaModelOption | null): MediaParams {
  if (!spec) return emptyParams();
  return {
    aspect: spec.kind === "image" && spec.autoAspect ? "auto" : spec.ratios[0] ?? "",
    size: spec.ratios.length === 0 ? spec.sizes[0] ?? "" : "",
    quality: spec.qualities[0] ?? "",
    resolution: spec.resolutions[0] ?? "",
    n: 1,
    duration: spec.duration?.default ?? 5,
  };
}

function normalizeParams(
  spec: MediaModelOption,
  value: Partial<MediaParams>,
): MediaParams {
  const defaults = defaultParams(spec);
  const duration = spec.duration;
  const rawDuration =
    typeof value.duration === "number" && Number.isFinite(value.duration)
      ? value.duration
      : defaults.duration;
  return {
    aspect:
      value.aspect === "auto" && spec.autoAspect
        ? "auto"
        : value.aspect && spec.ratios.includes(value.aspect)
          ? value.aspect
          : defaults.aspect,
    size:
      spec.ratios.length === 0 &&
      value.size &&
      spec.sizes.includes(value.size)
        ? value.size
        : defaults.size,
    quality:
      value.quality && spec.qualities.includes(value.quality)
        ? value.quality
        : defaults.quality,
    resolution:
      value.resolution && spec.resolutions.includes(value.resolution)
        ? value.resolution
        : defaults.resolution,
    n: Math.min(
      Math.max(1, Number.isInteger(value.n) ? value.n ?? 1 : 1),
      Math.max(1, spec.maxN),
    ),
    duration:
      duration && rawDuration >= duration.min && rawDuration <= duration.max
        ? Math.round(rawDuration)
        : defaults.duration,
  };
}

function findSpec(
  models: MediaModelsResponse | null,
  selection: MediaSelection | null,
): MediaModelOption | null {
  if (!models || !selection) return null;
  const provider = models.providers.find((group) => group.id === selection.providerId);
  return provider?.models.find((model) => model.id === selection.model) ?? null;
}

function fallbackSelection(
  models: MediaModelsResponse,
  mode: StudioMode,
): MediaSelection | null {
  return mode === "image" ? models.defaultImage : models.defaultVideo;
}

function lastGeneratedImage(turns: MediaTurn[]): MediaFile | null {
  for (let index = turns.length - 1; index >= 0; index -= 1) {
    const turn = turns[index];
    if (turn.role !== "assistant" || !turn.files) continue;
    for (let fileIndex = turn.files.length - 1; fileIndex >= 0; fileIndex -= 1) {
      const file = turn.files[fileIndex];
      if (file.mime.startsWith("image/")) return file;
    }
  }
  return null;
}

function lastGeneratedVideo(turns: MediaTurn[]): MediaFile | null {
  for (let index = turns.length - 1; index >= 0; index -= 1) {
    const turn = turns[index];
    if (turn.role !== "assistant" || !turn.files) continue;
    for (let fileIndex = turn.files.length - 1; fileIndex >= 0; fileIndex -= 1) {
      const file = turn.files[fileIndex];
      if (file.mime.startsWith("video/")) return file;
    }
  }
  return null;
}

function makeTurnId(): string {
  return newId();
}

function createMediaConversation(turns: MediaTurn[] = []): MediaConversation {
  const now = Date.now();
  return {
    id: newId(),
    createdAt: now,
    updatedAt: now,
    turns,
  };
}

function mediaConversationTitle(turns: MediaTurn[], fallback: string): string {
  const first = turns.find((turn) => turn.role === "user" && turn.text?.trim());
  if (!first?.text) return fallback;
  const cleaned = first.text.trim().replace(/\s+/g, " ");
  return cleaned.length > 34 ? `${cleaned.slice(0, 34)}…` : cleaned;
}

function mediaConversationTime(timestamp: number): string {
  try {
    return new Date(timestamp).toLocaleString("zh-CN", {
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  } catch {
    return "";
  }
}

function parseStoredConversation(value: unknown): MediaConversation | null {
  if (!isRecord(value)) return null;
  const turns = Array.isArray(value.turns)
    ? (value.turns.map(parseStoredTurn).filter(Boolean) as MediaTurn[]).slice(-60)
    : [];
  const createdAt =
    typeof value.createdAt === "number" && Number.isFinite(value.createdAt)
      ? value.createdAt
      : Date.now();
  const updatedAt =
    typeof value.updatedAt === "number" && Number.isFinite(value.updatedAt)
      ? value.updatedAt
      : createdAt;
  return {
    id: typeof value.id === "string" && value.id ? value.id : newId(),
    createdAt,
    updatedAt,
    turns,
  };
}

function parseStoredTurn(value: unknown): MediaTurn | null {
  if (!isRecord(value)) return null;
  const role = value.role === "user" || value.role === "assistant" ? value.role : null;
  if (!role) return null;
  const files = Array.isArray(value.files)
    ? value.files
        .filter((item): item is Record<string, unknown> => isRecord(item))
        .filter(
          (item) =>
            typeof item.id === "string" &&
            typeof item.url === "string" &&
            typeof item.mime === "string",
        )
        .map((item) => ({
          id: item.id as string,
          url: item.url as string,
          mime: item.mime as string,
          bytes: typeof item.bytes === "number" ? item.bytes : 0,
        }))
    : undefined;
  const referenceImages = Array.isArray(value.referenceImages)
    ? value.referenceImages
        .filter((item): item is Record<string, unknown> => isRecord(item))
        .filter(
          (item) =>
            typeof item.url === "string" &&
            item.url.length <= 1_000_000 &&
            (item.id === undefined || typeof item.id === "string") &&
            (item.name === undefined || typeof item.name === "string") &&
            (item.label === undefined || typeof item.label === "string") &&
            (item.fullUrl === undefined ||
              (typeof item.fullUrl === "string" &&
                item.fullUrl.length <= 4_000 &&
                !item.fullUrl.startsWith("data:") &&
                !item.fullUrl.startsWith("blob:"))),
        )
        .slice(0, 16)
        .map((item) => ({
          ...(typeof item.id === "string" ? { id: item.id } : {}),
          url: item.url as string,
          ...(typeof item.fullUrl === "string" ? { fullUrl: item.fullUrl } : {}),
          ...(typeof item.name === "string" ? { name: item.name.slice(0, 200) } : {}),
          ...(typeof item.label === "string" ? { label: item.label.slice(0, 20) } : {}),
        }))
    : undefined;
  return {
    id: typeof value.id === "string" && value.id ? value.id : makeTurnId(),
    role,
    createdAt:
      typeof value.createdAt === "number" && Number.isFinite(value.createdAt)
        ? value.createdAt
        : Date.now(),
    text: typeof value.text === "string" ? value.text : undefined,
    prompt: typeof value.prompt === "string" ? value.prompt : undefined,
    files: files && files.length > 0 ? files : undefined,
    providerName: typeof value.providerName === "string" ? value.providerName : undefined,
    modelId: typeof value.modelId === "string" ? value.modelId : undefined,
    error: typeof value.error === "string" ? value.error : undefined,
    note: typeof value.note === "string" ? value.note : undefined,
    refCount: typeof value.refCount === "number" ? value.refCount : undefined,
    ...(referenceImages && referenceImages.length > 0 ? { referenceImages } : {}),
  };
}

function readStoredState(key: string): StoredStudioState | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return null;
    const selection = isRecord(parsed.selection) &&
      typeof parsed.selection.providerId === "string" &&
      typeof parsed.selection.model === "string"
      ? { providerId: parsed.selection.providerId, model: parsed.selection.model }
      : null;
    const params = isRecord(parsed.params) ? (parsed.params as Partial<MediaParams>) : {};
    const common = {
      selection,
      params,
      assist: typeof parsed.assist === "boolean" ? parsed.assist : true,
      continuePrevious:
        typeof parsed.continuePrevious === "boolean" ? parsed.continuePrevious : true,
      videoSource:
        parsed.videoSource === "frames" || parsed.videoSource === "references"
          ? parsed.videoSource
          : "text",
      paramsCollapsed:
        typeof parsed.paramsCollapsed === "boolean" ? parsed.paramsCollapsed : true,
    } as const;
    if (parsed.version === 2 && Array.isArray(parsed.conversations)) {
      const conversations = parsed.conversations
        .map(parseStoredConversation)
        .filter((item): item is MediaConversation => Boolean(item))
        .slice(0, 50);
      if (conversations.length > 0) {
        const active = conversations.find((item) => item.id === parsed.activeConversationId);
        return {
          version: 2,
          conversations,
          activeConversationId: active?.id ?? conversations[0].id,
          ...common,
        };
      }
    }
    const legacyTurns = Array.isArray(parsed.turns)
      ? (parsed.turns.map(parseStoredTurn).filter(Boolean) as MediaTurn[]).slice(-60)
      : [];
    const conversation = createMediaConversation(legacyTurns);
    return {
      version: 2,
      conversations: [conversation],
      activeConversationId: conversation.id,
      ...common,
    };
  } catch {
    return null;
  }
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("读取文件失败。"));
    reader.readAsDataURL(file);
  });
}

async function createImageThumbnail(dataUrl: string, maxEdge = 64): Promise<string | undefined> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => {
      try {
        const scale = Math.min(1, maxEdge / Math.max(image.naturalWidth, image.naturalHeight));
        const width = Math.max(1, Math.round(image.naturalWidth * scale));
        const height = Math.max(1, Math.round(image.naturalHeight * scale));
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d");
        if (!context) {
          resolve(undefined);
          return;
        }
        context.fillStyle = "#fff";
        context.fillRect(0, 0, width, height);
        context.drawImage(image, 0, 0, width, height);
        const webp = canvas.toDataURL("image/webp", 0.55);
        const jpeg = canvas.toDataURL("image/jpeg", 0.55);
        resolve(webp.length <= jpeg.length ? webp : jpeg);
      } catch {
        resolve(undefined);
      }
    };
    image.onerror = () => resolve(undefined);
    image.src = dataUrl;
  });
}

async function uploadReferenceOriginal(image: UploadedImage): Promise<string | undefined> {
  try {
    const saved = await LumeFiles.saveImageBase64({ data: image.dataUrl });
    return toMediaFile(saved).url;
  } catch {
    return undefined;
  }
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  return fileToDataUrl(new File([blob], "reference", { type: blob.type || "image/png" }));
}

async function urlToDataUrl(url: string, signal?: AbortSignal): Promise<string> {
  const response = await fetch(url, { cache: "no-store", signal });
  if (!response.ok) throw new Error("读取图片失败。");
  return blobToDataUrl(await response.blob());
}

async function generatedImageDataUrl(file: MediaFile, signal?: AbortSignal): Promise<string> {
  try {
    return await readMediaDataUrl(file.id);
  } catch {
    /* Fall back to fetching the display URL (useful for non-native fallbacks). */
  }
  return urlToDataUrl(file.url, signal);
}

function cleanAssistPrompt(value: string): string {
  let text = value.trim();
  const fenced = /^```(?:[A-Za-z0-9_-]+)?\s*\n([\s\S]*?)\n```$/;
  const match = fenced.exec(text);
  if (match) text = match[1].trim();
  text = text.replace(/^提示词[：:]\s*/, "");
  const quoted = /^["“]([\s\S]*)["”]$/.exec(text);
  if (quoted) text = quoted[1].trim();
  return text;
}

function promptContext(turns: MediaTurn[]): string {
  return turns
    .slice(-8)
    .filter((turn) => turn.role === "user" || turn.role === "assistant")
    .map((turn) => {
      if (turn.role === "user") {
        return turn.text ? `用户：${turn.text.slice(0, 1400)}` : "";
      }
      if (turn.error) return "";
      return turn.prompt ? `助手：${turn.prompt.slice(0, 1400)}` : "";
    })
    .filter(Boolean)
    .join("\n");
}

export function MediaStudio({
  mode,
  models,
  loadingModels,
  modelsError,
  onRetryModels,
  onOpenSettings,
  chatModel,
  chatTemperature,
  imageTimeoutSec,
  onBusyChange,
}: MediaStudioProps) {
  const storageKey = mode === "image" ? "lume.media.image.v1" : "lume.media.video.v1";
  const [loaded, setLoaded] = useState(false);
  const [turns, setTurns] = useState<MediaTurn[]>([]);
  const [conversations, setConversations] = useState<MediaConversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  const [selection, setSelection] = useState<MediaSelection | null>(null);
  const [params, setParams] = useState<MediaParams>(emptyParams());
  const [assist, setAssist] = useState(true);
  const [continuePrevious, setContinuePrevious] = useState(true);
  const [videoSource, setVideoSource] = useState<VideoSourceMode>("text");
  const [paramsCollapsed, setParamsCollapsed] = useState(true);
  const [draft, setDraft] = useState("");
  const [actionError, setActionError] = useState("");
  const [downloadNote, setDownloadNote] = useState("");
  const [referencePreview, setReferencePreview] = useState<{ url: string; name?: string } | null>(null);
  useBackHandler(() => setReferencePreview(null), Boolean(referencePreview));
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [livePrompt, setLivePrompt] = useState("");
  const [promptReasoning, setPromptReasoning] = useState("");
  const [promptReasoningOpen, setPromptReasoningOpen] = useState(false);
  const [imageRefs, setImageRefs] = useState<UploadedImage[]>([]);
  const [videoRefs, setVideoRefs] = useState<UploadedImage[]>([]);
  const [firstFrame, setFirstFrame] = useState<UploadedImage | null>(null);
  const [lastFrame, setLastFrame] = useState<UploadedImage | null>(null);

  const scrollRef = useRef<HTMLDivElement>(null);
  const activeConversationIdRef = useRef("");
  const promptInputRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const videoReferenceInputRef = useRef<HTMLInputElement>(null);
  const firstFrameInputRef = useRef<HTMLInputElement>(null);
  const lastFrameInputRef = useRef<HTMLInputElement>(null);

  const validSelection = findSpec(models, selection) ? selection : null;
  const effectiveSelection = validSelection ?? (models ? fallbackSelection(models, mode) : null);
  const selectedSpec = findSpec(models, effectiveSelection);
  const effectiveParams = selectedSpec ? normalizeParams(selectedSpec, params) : emptyParams();
  const previousImage = useMemo(() => lastGeneratedImage(turns), [turns]);
  const previousVideo = useMemo(() => lastGeneratedVideo(turns), [turns]);
  const sortedConversations = useMemo(
    () => [...conversations].sort((a, b) => b.updatedAt - a.updatedAt),
    [conversations],
  );
  const canAssist = Boolean(chatModel);
  const hasVideoFrames = Boolean(firstFrame || lastFrame);
  const hasVideoReferences = videoRefs.length > 0;
  const canUseVideoFrames =
    mode === "video" && Boolean(selectedSpec && selectedSpec.maxRefs > 0);
  const canUseVideoReferences =
    mode === "video" && Boolean(selectedSpec?.referenceVideo?.maxImages);
  const effectiveVideoSource: VideoSourceMode =
    mode !== "video"
      ? "text"
      : videoSource === "references" && canUseVideoReferences
        ? "references"
        : videoSource === "frames" && canUseVideoFrames
          ? "frames"
          : "text";
  const activeReferenceVideo =
    mode === "video" && effectiveVideoSource === "references"
      ? selectedSpec?.referenceVideo
      : undefined;
  const activeVideoDurationRange = activeReferenceVideo?.duration ?? selectedSpec?.duration;
  const activeVideoResolutions =
    activeReferenceVideo?.resolutions ?? selectedSpec?.resolutions ?? [];
  const isEditingVideo =
    mode === "video" &&
    Boolean(previousVideo) &&
    Boolean(selectedSpec?.supportsEdit) &&
    continuePrevious &&
    !hasVideoFrames &&
    !hasVideoReferences;

  const handleBusyChange = useCallback(
    (nextBusy: boolean) => {
      onBusyChange(nextBusy);
    },
    [onBusyChange],
  );

  useEffect(() => {
    activeConversationIdRef.current = activeConversationId;
  }, [activeConversationId]);

  useEffect(() => {
    const stored = readStoredState(storageKey);
    if (stored) {
      setSelection(stored.selection);
      setParams({ ...emptyParams(), ...stored.params });
      setAssist(stored.assist);
      setContinuePrevious(stored.continuePrevious);
      setVideoSource(stored.videoSource);
      setParamsCollapsed(stored.paramsCollapsed);
      setConversations(stored.conversations);
      setActiveConversationId(stored.activeConversationId);
      const active =
        stored.conversations.find((conversation) => conversation.id === stored.activeConversationId) ??
        stored.conversations[0];
      setTurns(active?.turns ?? []);
    } else {
      const conversation = createMediaConversation();
      setConversations([conversation]);
      setActiveConversationId(conversation.id);
      setTurns(conversation.turns);
    }
    setLoaded(true);
  }, [storageKey]);

  useEffect(() => {
    const element = promptInputRef.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${Math.min(Math.max(element.scrollHeight, 48), 132)}px`;
  }, [draft, mode, isEditingVideo]);

  useEffect(() => {
    if (!loaded || conversations.length === 0 || !activeConversationId) return;
    const conversationsForSave = conversations.map((conversation) =>
      conversation.id === activeConversationId ? { ...conversation, turns } : conversation,
    );
    const storedConversations = conversationsForSave.map((conversation) => ({
      ...conversation,
      turns: conversation.turns.slice(-60).map((turn) => {
        if (!turn.referenceImages) return turn;
        return {
          ...turn,
          referenceImages: turn.referenceImages.map((reference) => {
            if (
              reference.fullUrl?.startsWith("data:") ||
              reference.fullUrl?.startsWith("blob:")
            ) {
              const { fullUrl: _volatile, ...durable } = reference;
              return durable;
            }
            return reference;
          }),
        };
      }),
    }));
    const base = {
      version: 2 as const,
      activeConversationId,
      selection,
      params,
      assist,
      continuePrevious,
      videoSource,
      paramsCollapsed,
    };
    const write = (conversationsToStore: MediaConversation[]) => {
      window.localStorage.setItem(
        storageKey,
        JSON.stringify({ ...base, conversations: conversationsToStore } satisfies StoredStudioState),
      );
    };
    try {
      write(storedConversations);
      return;
    } catch {
      /* Fall through and free space by dropping reference thumbnails. */
    }
    const trimmed = storedConversations.map((conversation) => ({
      ...conversation,
      turns: conversation.turns.map((turn) => ({ ...turn })),
    }));
    const ordered = [...trimmed].sort((a, b) => a.updatedAt - b.updatedAt);
    for (const conversation of ordered) {
      for (let index = 0; index < conversation.turns.length; index += 1) {
        if (!conversation.turns[index].referenceImages?.length) continue;
        conversation.turns[index] = {
          ...conversation.turns[index],
          referenceImages: undefined,
        };
        try {
          write(trimmed);
          return;
        } catch {
          /* Try dropping the next-oldest reference images. */
        }
      }
    }
  }, [
    loaded,
    storageKey,
    selection,
    params,
    assist,
    continuePrevious,
    videoSource,
    paramsCollapsed,
    turns,
    conversations,
    activeConversationId,
  ]);

  useEffect(() => {
    if (!loaded || !activeConversationId) return;
    setConversations((previous) => {
      const index = previous.findIndex((conversation) => conversation.id === activeConversationId);
      if (index < 0) return previous;
      if (previous[index].turns === turns) return previous;
      const next = [...previous];
      next[index] = { ...previous[index], turns, updatedAt: Date.now() };
      return next;
    });
  }, [turns, activeConversationId, loaded]);

  useEffect(() => {
    if (!loaded || !models) return;
    if (selectedSpec) {
      setParams((previous) => normalizeParams(selectedSpec, previous));
      return;
    }
    const fallback = fallbackSelection(models, mode);
    if (!fallback) {
      if (selection) setSelection(null);
      setParams(emptyParams());
      return;
    }
    const fallbackSpec = findSpec(models, fallback);
    if (selection?.providerId !== fallback.providerId || selection?.model !== fallback.model) {
      setSelection(fallback);
      setParams(defaultParams(fallbackSpec));
    }
  }, [loaded, models, mode, selectedSpec, selection]);

  useEffect(() => {
    if (mode !== "video" || !selectedSpec) return;
    setParams((previous) => {
      const durationRange = activeVideoDurationRange;
      const duration = durationRange
        ? Math.min(durationRange.max, Math.max(durationRange.min, previous.duration))
        : previous.duration;
      const resolution =
        activeVideoResolutions.length > 0 && !activeVideoResolutions.includes(previous.resolution)
          ? activeVideoResolutions[0]
          : previous.resolution;
      if (duration === previous.duration && resolution === previous.resolution) {
        return previous;
      }
      return { ...previous, duration, resolution };
    });
  }, [mode, selectedSpec, activeVideoDurationRange, activeVideoResolutions]);

  useEffect(() => {
    handleBusyChange(busy);
  }, [busy, handleBusyChange]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      handleBusyChange(false);
    };
  }, [handleBusyChange]);

  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    element.scrollTop = element.scrollHeight;
  }, [turns, busy, status, livePrompt]);

  function appendTurn(turn: Omit<MediaTurn, "id" | "role" | "createdAt">): void {
    setTurns((previous) => [
      ...previous,
      { id: makeTurnId(), role: "assistant", createdAt: Date.now(), ...turn },
    ]);
  }

  function appendError(error: string, prompt?: string, note?: string): void {
    appendTurn({ error, prompt, note });
  }

  function selectMediaModel(providerId: string, model: string): void {
    if (busy || !models) return;
    const next = { providerId, model };
    const spec = findSpec(models, next);
    setSelection(next);
    setParams(defaultParams(spec));
    setImageRefs([]);
    setVideoRefs([]);
    setFirstFrame(null);
    setLastFrame(null);
    setVideoSource((previous) => {
      if (previous === "references" && !spec?.referenceVideo?.maxImages) return "text";
      if (previous === "frames" && (!spec || spec.maxRefs === 0)) return "text";
      return previous;
    });
    setActionError("");
  }

  function resetMediaInputs(): void {
    setImageRefs([]);
    setVideoRefs([]);
    setFirstFrame(null);
    setLastFrame(null);
    setDraft("");
    setActionError("");
    setLivePrompt("");
    setReferencePreview(null);
    setHistoryOpen(false);
  }

  function startNewConversation(): void {
    if (busy) return;
    if (turns.length === 0) {
      resetMediaInputs();
      return;
    }
    const now = Date.now();
    const previousConversations = conversations.map((conversation) =>
      conversation.id === activeConversationId
        ? { ...conversation, turns, updatedAt: now }
        : conversation,
    );
    const conversation = createMediaConversation();
    setConversations([...previousConversations, conversation]);
    setActiveConversationId(conversation.id);
    activeConversationIdRef.current = conversation.id;
    setTurns(conversation.turns);
    resetMediaInputs();
  }

  function switchConversation(conversationId: string): void {
    if (busy) return;
    if (conversationId === activeConversationId) {
      setHistoryOpen(false);
      return;
    }
    const target = conversations.find((conversation) => conversation.id === conversationId);
    if (!target) return;
    const updated = conversations.map((conversation) =>
      conversation.id === activeConversationId ? { ...conversation, turns } : conversation,
    );
    setConversations(updated);
    setActiveConversationId(target.id);
    activeConversationIdRef.current = target.id;
    setTurns(target.turns);
    resetMediaInputs();
  }

  function deleteConversation(conversationId: string): void {
    if (busy) return;
    const target = conversations.find((conversation) => conversation.id === conversationId);
    if (!target) return;
    if (
      target.turns.length > 0 &&
      !window.confirm(
        `删除这段${mode === "image" ? "生图" : "生视频"}对话？删除后无法恢复。`,
      )
    ) {
      return;
    }
    const updated = conversations.map((conversation) =>
      conversation.id === activeConversationId ? { ...conversation, turns } : conversation,
    );
    const remaining = updated.filter((conversation) => conversation.id !== conversationId);
    if (remaining.length === 0) {
      const conversation = createMediaConversation();
      setConversations([conversation]);
      setActiveConversationId(conversation.id);
      activeConversationIdRef.current = conversation.id;
      setTurns(conversation.turns);
      resetMediaInputs();
      return;
    }
    if (conversationId === activeConversationId) {
      const next = [...remaining].sort((a, b) => b.updatedAt - a.updatedAt)[0];
      setConversations(remaining);
      setActiveConversationId(next.id);
      activeConversationIdRef.current = next.id;
      setTurns(next.turns);
      resetMediaInputs();
      return;
    }
    setConversations(remaining);
  }

  async function readUploaded(file: File): Promise<UploadedImage> {
    if (!file.type.startsWith("image/")) throw new Error("只能添加图片文件。");
    if (file.size > MAX_UPLOAD_BYTES) throw new Error("单张图片不能超过 12 MB。");
    const dataUrl = await fileToDataUrl(file);
    return {
      id: makeTurnId(),
      name: file.name,
      dataUrl,
      bytes: file.size,
      thumbnail: await createImageThumbnail(dataUrl),
    };
  }

  async function handleImageFiles(files: FileList | null): Promise<void> {
    if (!files || !selectedSpec || busy) return;
    const available = Math.max(0, selectedSpec.maxRefs - imageRefs.length);
    if (available === 0) {
      setActionError(`这个模型最多支持 ${selectedSpec.maxRefs} 张参考图。`);
      return;
    }
    const list = Array.from(files).slice(0, available);
    try {
      const uploaded: UploadedImage[] = [];
      for (const file of list) uploaded.push(await readUploaded(file));
      setImageRefs((previous) => [...previous, ...uploaded]);
      setActionError("");
      if (files.length > available) {
        setActionError(`只保留了前 ${available} 张参考图。`);
      }
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "读取参考图失败。");
    }
  }

  async function handleFrameFile(
    files: FileList | null,
    target: "first" | "last",
  ): Promise<void> {
    if (!files || busy) return;
    const file = files[0];
    if (!file) return;
    try {
      const uploaded = await readUploaded(file);
      if (target === "first") setFirstFrame(uploaded);
      else setLastFrame(uploaded);
      if (mode === "video") setContinuePrevious(false);
      setActionError("");
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "读取参考图失败。");
    }
  }

  function handleVideoSourceChange(next: VideoSourceMode): void {
    if (busy || !selectedSpec) return;
    if (next === "frames" && !canUseVideoFrames) return;
    if (next === "references" && !canUseVideoReferences) return;
    if (next === "references" || next === "text") {
      setFirstFrame(null);
      setLastFrame(null);
    }
    if (next === "frames" || next === "text") {
      setVideoRefs([]);
    }
    setVideoSource(next);
    setActionError("");
  }

  async function handleVideoReferenceFiles(files: FileList | null): Promise<void> {
    if (!files || !selectedSpec?.referenceVideo || busy) return;
    const maxImages = selectedSpec.referenceVideo.maxImages;
    const available = Math.max(0, maxImages - videoRefs.length);
    if (available === 0) {
      setActionError(`这个模型最多支持 ${maxImages} 张参考图。`);
      return;
    }
    const list = Array.from(files).slice(0, available);
    try {
      const uploaded: UploadedImage[] = [];
      for (const file of list) uploaded.push(await readUploaded(file));
      setVideoRefs((previous) => [...previous, ...uploaded]);
      setContinuePrevious(false);
      setActionError(
        files.length > available ? `只保留了前 ${available} 张参考图。` : "",
      );
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "读取参考图失败。");
    }
  }

  function buildMediaPayload(
    rawPrompt: string,
    mediaRefs: string[],
  ): Record<string, unknown> {
    if (!selectedSpec || !effectiveSelection) throw new Error("请选择媒体模型。");
    if (mode === "image") {
      return {
        providerId: effectiveSelection.providerId,
        model: effectiveSelection.model,
        prompt: rawPrompt,
        n: effectiveParams.n,
        ...((selectedSpec.ratios.length > 0 || selectedSpec.autoAspect) && effectiveParams.aspect
          ? { aspect: effectiveParams.aspect }
          : {}),
        ...(selectedSpec.ratios.length === 0 && selectedSpec.sizes.length > 0 && effectiveParams.size
          ? { size: effectiveParams.size }
          : {}),
        ...(effectiveParams.quality ? { quality: effectiveParams.quality } : {}),
        ...(effectiveParams.resolution ? { resolution: effectiveParams.resolution } : {}),
        ...(mediaRefs.length > 0 ? { refs: mediaRefs } : {}),
      };
    }
    const videoDuration = activeVideoDurationRange
      ? Math.min(
          activeVideoDurationRange.max,
          Math.max(activeVideoDurationRange.min, effectiveParams.duration),
        )
      : undefined;
    const videoResolution =
      activeVideoResolutions.length === 0
        ? undefined
        : activeVideoResolutions.includes(effectiveParams.resolution)
          ? effectiveParams.resolution
          : activeVideoResolutions[0];
    return {
      providerId: effectiveSelection.providerId,
      model: effectiveSelection.model,
      prompt: rawPrompt,
      ...(selectedSpec.ratios.length > 0 && !hasVideoFrames && effectiveParams.aspect
        ? { aspect: effectiveParams.aspect }
        : {}),
      ...(videoDuration !== undefined ? { duration: videoDuration } : {}),
      ...(videoResolution ? { resolution: videoResolution } : {}),
      ...(effectiveVideoSource === "frames" && firstFrame
        ? { firstFrame: firstFrame.dataUrl }
        : {}),
      ...(effectiveVideoSource === "frames" && lastFrame
        ? { lastFrame: lastFrame.dataUrl }
        : {}),
      ...(effectiveVideoSource === "references" && videoRefs.length > 0
        ? { referenceImages: videoRefs.map((reference) => reference.dataUrl) }
        : {}),
    };
  }

  async function optimizePrompt(
    rawPrompt: string,
    priorTurns: MediaTurn[],
    referenceHint: string,
    signal: AbortSignal,
    editingVideo = false,
    referenceVideo = false,
  ): Promise<PromptOptimization> {
    setPromptReasoning("");
    setPromptReasoningOpen(false);
    if (assist && chatModel) setPromptReasoningOpen(true);
    if (!assist || !chatModel) {
      return {
        prompt: rawPrompt,
        warning: assist && !chatModel && models ? "没有可用的对话模型，本次使用原始提示词。" : undefined,
      };
    }
    setStatus("正在用当前对话模型优化提示词…");
    setLivePrompt("");
    const history = promptContext(priorTurns);
    const content = [
      history ? `之前的媒体对话：\n${history}` : "",
      `本轮用户要求：\n${rawPrompt}`,
      referenceHint,
      "只输出最终提示词。",
    ]
      .filter(Boolean)
      .join("\n\n");
    const systemPrompt =
      mode === "image"
        ? IMAGE_PROMPT_ENGINEER
        : editingVideo
          ? VIDEO_EDIT_PROMPT_ENGINEER
          : referenceVideo
            ? VIDEO_REFERENCE_PROMPT_ENGINEER
            : VIDEO_PROMPT_ENGINEER;
    try {
      let streamed = "";
      let reasoning = "";
      let foldedReasoning = false;
      const result = await streamChat(
        {
          providerId: chatModel.providerId,
          model: chatModel.model,
          ...(chatTemperature !== undefined ? { temperature: chatTemperature } : {}),
          systemPrompt,
          messages: [{ role: "user", content }],
        },
        {
          signal,
          onDelta: (text) => {
            if (!foldedReasoning) {
              foldedReasoning = true;
              setPromptReasoningOpen(false);
            }
            streamed += text;
            setLivePrompt(streamed);
          },
          onReasoning: (text) => {
            reasoning += text;
            setPromptReasoning(reasoning);
          },
        },
      );
      if (!result.ok) throw new Error(result.error);
      const cleaned = cleanAssistPrompt(streamed);
      if (!cleaned) throw new Error("对话模型没有返回可用提示词。");
      return { prompt: cleaned };
    } catch (error) {
      if (signal.aborted) throw error;
      return {
        prompt: rawPrompt,
        warning: `对话模型提示词优化失败，本次使用原始提示词。${error instanceof Error ? `（${error.message}）` : ""}`,
      };
    }
  }

  async function pollVideo(
    providerId: string,
    model: string,
    requestId: string,
    signal: AbortSignal,
  ): Promise<MediaFile> {
    const deadline = Date.now() + 30 * 60 * 1000;
    while (true) {
      if (signal.aborted) throw new DOMException("Aborted", "AbortError");
      const data = await getVideoStatus({ providerId, model, requestId, signal });
      if (data.status === "done" && data.file) {
        setStatus("下载视频文件…");
        return data.file;
      }
      if (data.status === "failed") {
        throw new Error(data.error || "视频生成失败。");
      }
      const progress = typeof data.progress === "number" ? ` ${Math.round(data.progress)}%` : "";
      setStatus(data.status === "running" ? `视频生成中${progress}…` : "视频排队中…");
      if (Date.now() > deadline) throw new Error("视频生成等待超时。");
      await sleep(VIDEO_POLL_MS, signal);
    }
  }

  async function handleGenerate(): Promise<void> {
    if (busy || !selectedSpec || !effectiveSelection) return;
    const rawPrompt = draft.trim();
    if (!rawPrompt) {
      setActionError("先写下你想生成或修改的内容。");
      return;
    }
    const editingVideo = mode === "video" && isEditingVideo;
    const willUseManualRefs = mode === "image" && imageRefs.length > 0;
    const willUsePreviousImage =
      mode === "image" &&
      selectedSpec.maxRefs > 0 &&
      !willUseManualRefs &&
      continuePrevious &&
      Boolean(previousImage);
    const plannedRefs =
      mode === "image"
        ? willUseManualRefs
          ? imageRefs.length
          : willUsePreviousImage
            ? 1
            : 0
        : editingVideo
          ? 0
          : effectiveVideoSource === "references"
            ? videoRefs.length
            : effectiveVideoSource === "frames"
              ? (firstFrame ? 1 : 0) + (lastFrame ? 1 : 0)
              : 0;

    if (mode === "image" && selectedSpec.editOnly && plannedRefs === 0) {
      setActionError("这个模型需要先添加参考图，或先生成一张图片再继续修改。");
      return;
    }
    if (mode === "video" && !editingVideo) {
      if (effectiveVideoSource === "frames" && !hasVideoFrames) {
        setActionError("首尾帧方式需要至少添加首帧或尾帧；如果只是文字生成，请切换到“文字”。");
        return;
      }
      if (effectiveVideoSource === "references" && videoRefs.length === 0) {
        setActionError("参考图方式需要至少添加一张参考图；如果只是文字生成，请切换到“文字”。");
        return;
      }
      if (
        effectiveVideoSource === "references" &&
        selectedSpec.referenceVideo &&
        videoRefs.length > selectedSpec.referenceVideo.maxImages
      ) {
        setActionError(`这个模型最多支持 ${selectedSpec.referenceVideo.maxImages} 张参考图。`);
        return;
      }
    }
    if (mode === "video" && lastFrame && !selectedSpec.firstLastFrames) {
      setActionError("当前视频模型不支持尾帧参考图。");
      return;
    }
    if (mode === "image" && plannedRefs > selectedSpec.maxRefs) {
      setActionError(`这个模型最多支持 ${selectedSpec.maxRefs} 张参考图。`);
      return;
    }

    const sentReferences: MediaTurnReference[] = [];
    const referenceUploads = new Map<string, UploadedImage>();
    if (mode === "image") {
      if (imageRefs.length > 0) {
        for (const reference of imageRefs.slice(0, selectedSpec.maxRefs)) {
          sentReferences.push({
            id: reference.id,
            url: reference.thumbnail ?? reference.dataUrl,
            fullUrl: reference.dataUrl,
            name: reference.name,
          });
          referenceUploads.set(reference.id, reference);
        }
      } else if (willUsePreviousImage && previousImage) {
        sentReferences.push({
          id: previousImage.id,
          url: previousImage.url,
          fullUrl: previousImage.url,
          name: "上一张生成图",
          label: "上一张图",
        });
      }
    } else if (!editingVideo) {
      if (effectiveVideoSource === "frames") {
        if (firstFrame) {
          sentReferences.push({
            id: firstFrame.id,
            url: firstFrame.thumbnail ?? firstFrame.dataUrl,
            fullUrl: firstFrame.dataUrl,
            name: firstFrame.name,
            label: "首帧",
          });
          referenceUploads.set(firstFrame.id, firstFrame);
        }
        if (lastFrame) {
          sentReferences.push({
            id: lastFrame.id,
            url: lastFrame.thumbnail ?? lastFrame.dataUrl,
            fullUrl: lastFrame.dataUrl,
            name: lastFrame.name,
            label: "尾帧",
          });
          referenceUploads.set(lastFrame.id, lastFrame);
        }
      } else if (effectiveVideoSource === "references") {
        for (const reference of videoRefs.slice(0, selectedSpec.referenceVideo?.maxImages ?? 0)) {
          sentReferences.push({
            id: reference.id,
            url: reference.thumbnail ?? reference.dataUrl,
            fullUrl: reference.dataUrl,
            name: reference.name,
          });
          referenceUploads.set(reference.id, reference);
        }
      }
    }
    const priorTurns = turns;
    const controller = new AbortController();
    abortRef.current = controller;
    let submittedVideo = false;
    let usedPrompt = rawPrompt;
    setActionError("");
    setBusy(true);
    setLivePrompt("");
    setStatus(
      mode === "image"
        ? "准备生成图片…"
        : editingVideo
          ? "准备编辑上一段视频…"
          : "准备提交视频任务…",
    );
    setDraft("");
    const conversationId = activeConversationId;
    const userTurnId = makeTurnId();
    const userTurn: MediaTurn = {
      id: userTurnId,
      role: "user",
      createdAt: Date.now(),
      text: rawPrompt,
      refCount: plannedRefs,
      ...(sentReferences.length > 0 ? { referenceImages: sentReferences } : {}),
    };
    setTurns((previous) => [...previous, userTurn]);
    setConversations((previous) =>
      previous.map((conversation) =>
        conversation.id === conversationId
          ? {
              ...conversation,
              turns: [...turns, userTurn],
              updatedAt: Date.now(),
            }
          : conversation,
      ),
    );
    if (referenceUploads.size > 0) {
      void Promise.all(
        Array.from(referenceUploads.entries()).map(async ([referenceId, image]) => {
          const fullUrl = await uploadReferenceOriginal(image);
          if (!fullUrl) return;
          const updateReference = (turn: MediaTurn): MediaTurn => {
            if (turn.id !== userTurnId || !turn.referenceImages) return turn;
            return {
              ...turn,
              referenceImages: turn.referenceImages.map((reference) =>
                reference.id === referenceId ? { ...reference, fullUrl } : reference,
              ),
            };
          };
          setConversations((previous) =>
            previous.map((conversation) =>
              conversation.id === conversationId
                ? {
                    ...conversation,
                    turns: conversation.turns.map(updateReference),
                  }
                : conversation,
            ),
          );
          if (activeConversationIdRef.current === conversationId) {
            setTurns((previous) => previous.map(updateReference));
          }
        }),
      );
    }

    try {
      let mediaRefs: string[] = [];
      if (mode === "image" && selectedSpec.maxRefs > 0) {
        if (imageRefs.length > 0) {
          mediaRefs = imageRefs
            .slice(0, selectedSpec.maxRefs)
            .map((image) => image.dataUrl);
        } else if (willUsePreviousImage && previousImage) {
          setStatus("读取上一张生成图作为参考…");
          mediaRefs = [await generatedImageDataUrl(previousImage, controller.signal)];
        }
      }
      let referenceHint = "";
      if (mode === "image") {
        if (mediaRefs.length > 0) {
          referenceHint = "本轮会使用参考图进行修改；需要保留未被要求改变的部分。";
        } else if (selectedSpec.editOnly) {
          referenceHint = "本轮必须使用参考图才能生成。";
        }
      } else if (editingVideo) {
        referenceHint = "本轮要修改上一段视频；输出会继承原视频的时长、比例和清晰度，请突出需要改变的部分，并尽量保持其他内容不变。";
      } else if (effectiveVideoSource === "references" && videoRefs.length > 0) {
        referenceHint =
          selectedSpec.protocol === "minimax-video"
            ? "本轮采用参考图方式生成视频（不是首帧锁定）。参考图按上传顺序可用“参考图1”“参考图2”…… 指代，请保留这些对应关系，不要把它们写成首帧。"
            : "本轮采用参考图方式生成视频（不是首帧锁定）。参考图按上传顺序可用 <IMAGE_0>、<IMAGE_1>… 指代，请保留这些对应关系，不要把它们写成首帧。";
      } else if (effectiveVideoSource === "frames" && plannedRefs > 0) {
        referenceHint = `本轮会使用 ${plannedRefs} 张首帧/尾帧参考图，请描述它们之间的动作衔接。`;
      }

      const optimized = await optimizePrompt(
        rawPrompt,
        priorTurns,
        referenceHint,
        controller.signal,
        editingVideo,
        mode === "video" && effectiveVideoSource === "references" && videoRefs.length > 0,
      );
      usedPrompt = optimized.prompt;
      const mediaPrompt = optimized.prompt;
      const payload =
        editingVideo && previousVideo
          ? {
              providerId: effectiveSelection.providerId,
              model: effectiveSelection.model,
              prompt: mediaPrompt,
              sourceFileId: previousVideo.id,
            }
          : buildMediaPayload(mediaPrompt, mediaRefs);
      const warning = optimized.warning;

      if (mode === "image") {
        setStatus(`正在用 ${selectedSpec.label} 生成图片…`);
        const data = await generateImages({
          ...(payload as unknown as Omit<ImageGenerationInput, "signal">),
          signal: controller.signal,
          timeoutMs:
            Math.min(
              1800,
              Math.max(30, Math.round(imageTimeoutSec ?? CLIENT_CONFIG.imageTimeoutMs / 1000)),
            ) * 1000,
        });
        if (!data.files || data.files.length === 0) throw new Error("服务商没有返回图片。");
        appendTurn({
          prompt: mediaPrompt,
          files: data.files,
          providerName: data.providerName,
          modelId: data.model,
          note: warning,
        });
        setImageRefs([]);
      } else {
        setStatus(editingVideo ? "正在提交视频编辑任务…" : "正在提交视频任务…");
        const data = editingVideo
          ? await submitVideoEdit({
              providerId: effectiveSelection.providerId,
              model: effectiveSelection.model,
              prompt: mediaPrompt,
              sourceFileId: previousVideo?.id ?? "",
              signal: controller.signal,
            })
          : await submitVideo({
              ...(payload as unknown as Omit<VideoSubmitInput, "signal">),
              signal: controller.signal,
            });
        submittedVideo = true;
        setStatus("视频任务已提交，排队中…");
        const file = await pollVideo(
          effectiveSelection.providerId,
          effectiveSelection.model,
          data.requestId,
          controller.signal,
        );
        appendTurn({
          prompt: mediaPrompt,
          files: [file],
          providerName: data.providerName,
          modelId: data.model,
          note: editingVideo
            ? warning
              ? `基于上一段视频修改。${warning}`
              : "基于上一段视频修改。"
            : warning,
        });
        setFirstFrame(null);
        setLastFrame(null);
        setVideoRefs([]);
      }
    } catch (error) {
      if (controller.signal.aborted) {
        appendError(
          submittedVideo
            ? "已停止等待，视频任务可能仍在服务商后台生成。"
            : "已停止本次生成。",
          usedPrompt,
        );
      } else {
        appendError(
          error instanceof Error ? error.message : "媒体生成失败。",
          usedPrompt,
        );
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setBusy(false);
      setStatus("");
      setLivePrompt("");
    }
  }

  function handleStop(): void {
    abortRef.current?.abort();
    setStatus("正在停止…");
  }

  async function handleDownload(file: MediaFile): Promise<void> {
    setDownloadNote("");
    setActionError("");
    try {
      const location = await saveMediaToDownloads(file);
      setDownloadNote(`已保存到${location}`);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "保存失败，请稍后重试。");
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>): void {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      if (!busy) void handleGenerate();
    }
  }

  if (!loaded) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center p-6 text-sm text-muted">
        正在准备媒体工作区…
      </div>
    );
  }

  if (modelsError) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl border border-danger/25 bg-danger/[0.05] p-4 text-sm text-danger">
          <p className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            无法读取媒体模型：{modelsError}
          </p>
          <button
            type="button"
            onClick={onRetryModels}
            className="mt-3 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition hover:bg-danger/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            重试
          </button>
        </div>
      </div>
    );
  }

  if (loadingModels && !models) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center gap-2 p-6 text-sm text-muted">
        <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
        正在读取媒体模型…
      </div>
    );
  }

  if (!selectedSpec || !effectiveSelection || !models) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl border border-dashed border-line px-5 py-7 text-center">
          <p className="text-sm font-medium text-ink">
            还没有可用的{mode === "image" ? "生图" : "生视频"}模型
          </p>
          <p className="mt-2 text-xs leading-5 text-muted">
            在「设置 → 服务商」里拉取并勾选对应的图片或视频模型即可。
            {mode === "video" ? " MiniMax H3 等视频模型也在这里选择。" : ""}
          </p>
          <button
            type="button"
            onClick={onOpenSettings}
            className="mt-4 rounded-xl bg-accent px-3.5 py-2 text-xs font-medium text-white transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
          >
            打开设置
          </button>
        </div>
      </div>
    );
  }

  const title = mode === "image" ? "生图" : "生视频";
  const submitDisabled = busy || !draft.trim();
  const showPreviousToggle =
    mode === "image" &&
    selectedSpec.maxRefs > 0 &&
    previousImage !== null &&
    imageRefs.length === 0;
  const showImageRefs = mode === "image" && selectedSpec.maxRefs > 0;
  const showVideoSourceSwitch =
    mode === "video" && !isEditingVideo && (canUseVideoFrames || canUseVideoReferences);
  const showVideoFrames =
    mode === "video" &&
    !isEditingVideo &&
    effectiveVideoSource === "frames" &&
    canUseVideoFrames;
  const showVideoReferences =
    mode === "video" &&
    !isEditingVideo &&
    effectiveVideoSource === "references" &&
    canUseVideoReferences;
  const showVideoEditToggle =
    mode === "video" && Boolean(previousVideo) && selectedSpec.supportsEdit;
  const willUseImageReference =
    mode === "image" &&
    selectedSpec.maxRefs > 0 &&
    (imageRefs.length > 0 || (continuePrevious && Boolean(previousImage)));

  const imageParamsSummary = [
    selectedSpec.ratios.length === 0 && effectiveParams.size
      ? effectiveParams.size
      : effectiveParams.aspect === "auto"
        ? "自动比例"
        : effectiveParams.aspect,
    effectiveParams.quality ? `质量 ${effectiveParams.quality}` : "",
    effectiveParams.resolution || "",
    imageRefs.length > 0 ? `${imageRefs.length} 张参考图` : "",
    selectedSpec.maxN > 1 && effectiveParams.n > 1 ? `${effectiveParams.n} 张` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const videoParamsSummary = [
    isEditingVideo
      ? "编辑上一段"
      : effectiveVideoSource === "text"
        ? "文字"
        : effectiveVideoSource === "frames"
          ? selectedSpec.firstLastFrames
            ? "首尾帧"
            : "首帧"
          : "参考图",
    effectiveVideoSource === "frames" && hasVideoFrames
      ? `${(firstFrame ? 1 : 0) + (lastFrame ? 1 : 0)} 张参考帧`
      : "",
    effectiveVideoSource === "references" && videoRefs.length > 0
      ? `${videoRefs.length} 张参考图`
      : "",
    !isEditingVideo && effectiveVideoSource !== "frames" && effectiveParams.aspect
      ? effectiveParams.aspect
      : "",
    effectiveParams.resolution || "",
    activeVideoDurationRange ? `${effectiveParams.duration} 秒` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const paramsSummary = (mode === "image" ? imageParamsSummary : videoParamsSummary) || "使用默认参数";
  const paramsToggleButton = (
    <button
      type="button"
      onClick={() => setParamsCollapsed((previous) => !previous)}
      aria-expanded={!paramsCollapsed}
      aria-controls="lume-media-params"
      title={paramsCollapsed ? "展开参数" : "收起参数"}
      className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md border border-line/70 bg-canvas px-1.5 text-[10px] font-medium text-muted transition hover:border-accent/40 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
    >
      {paramsCollapsed ? "展开参数" : "收起参数"}
      {paramsCollapsed ? (
        <ChevronDown className="h-3 w-3" aria-hidden="true" />
      ) : (
        <ChevronUp className="h-3 w-3" aria-hidden="true" />
      )}
    </button>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {referencePreview ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="查看参考图原图"
          className="fixed inset-0 z-[100] flex flex-col bg-black/90 p-4 backdrop-blur-sm"
          onClick={() => setReferencePreview(null)}
        >
          <div className="flex shrink-0 items-center justify-between gap-3 text-white/90">
            <span className="min-w-0 truncate text-xs">
              {referencePreview.name || "参考图原图"}
            </span>
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                setReferencePreview(null);
              }}
              aria-label="关闭原图"
              className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/10 text-white transition hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <div className="flex min-h-0 flex-1 items-center justify-center py-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={referencePreview.url}
              alt={referencePreview.name || "参考图原图"}
              className="max-h-full max-w-full object-contain"
              onClick={(event) => event.stopPropagation()}
            />
          </div>
        </div>
      ) : null}
      <Modal
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        title={mode === "image" ? "生图历史对话" : "生视频历史对话"}
      >
        <div className="space-y-2 px-5 py-4">
          <p className="text-[11px] leading-5 text-muted">
            每次新建对话都会保留在这里，可以随时切换或删除。
          </p>
          {sortedConversations.map((conversation) => {
            const conversationTurns =
              conversation.id === activeConversationId ? turns : conversation.turns;
            const active = conversation.id === activeConversationId;
            const title = mediaConversationTitle(
              conversationTurns,
              mode === "image" ? "新的生图对话" : "新的生视频对话",
            );
            const generationCount = conversationTurns.filter(
              (turn) => turn.role === "assistant" && Boolean(turn.files?.length),
            ).length;
            return (
              <div
                key={conversation.id}
                className={clsx(
                  "flex items-center gap-1 rounded-xl border",
                  active
                    ? "border-accent/50 bg-accent-soft/50"
                    : "border-line/70 bg-canvas/50",
                )}
              >
                <button
                  type="button"
                  onClick={() => switchConversation(conversation.id)}
                  disabled={busy}
                  className="min-w-0 flex-1 px-3 py-2.5 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <span className="flex items-center gap-2">
                    <span className="truncate text-sm font-medium text-ink">{title}</span>
                    {active ? (
                      <span className="shrink-0 rounded-full bg-accent/10 px-1.5 py-0.5 text-[9px] font-medium text-accent">
                        当前
                      </span>
                    ) : null}
                  </span>
                  <span className="mt-1 block text-[10px] text-muted">
                    {generationCount > 0 ? `${generationCount} 次生成` : "暂无生成"} ·{" "}
                    {mediaConversationTime(conversation.updatedAt)}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => deleteConversation(conversation.id)}
                  disabled={busy}
                  aria-label={`删除对话：${title}`}
                  title="删除对话"
                  className="mr-2 grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-danger/10 hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            );
          })}
          <button
            type="button"
            onClick={startNewConversation}
            disabled={busy}
            className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-xl border border-line bg-canvas px-3 text-xs font-medium text-ink transition hover:border-accent/40 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            新建对话
          </button>
        </div>
      </Modal>
      <div className="shrink-0 border-b border-line/70 bg-canvas/70 px-4 py-2 sm:px-6">
        <div className="mx-auto flex w-full max-w-4xl flex-wrap items-center gap-2">
          <div className="relative min-w-[10rem] flex-1 sm:flex-none">
            <ModelSelect
              id={`lume-${mode}-model`}
              providers={models.providers}
              providerId={effectiveSelection.providerId}
              model={effectiveSelection.model}
              onChange={selectMediaModel}
              disabled={busy}
              placeholder={`选择${title}模型`}
              ariaLabel={`选择${title}模型`}
              className="h-9 w-full max-w-[16rem] appearance-none truncate rounded-xl border border-line bg-surface pl-3 pr-8 text-xs font-medium text-ink shadow-sm outline-none transition hover:border-accent/40 focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-60"
            />
            <ChevronDown
              className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted"
              aria-hidden="true"
            />
          </div>

          <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-muted">
            <input
              type="checkbox"
              checked={assist}
              disabled={busy || !canAssist}
              onChange={(event) => setAssist(event.target.checked)}
              className="h-3.5 w-3.5 accent-accent"
            />
            用对话模型优化提示词
          </label>

          <button
            type="button"
            onClick={() => setHistoryOpen(true)}
            disabled={busy || conversations.length === 0}
            aria-label="历史对话"
            title="历史对话"
            className="inline-flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-[11px] font-medium text-muted transition hover:bg-black/5 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50 dark:hover:bg-white/[0.06]"
          >
            <HistoryIcon className="h-3.5 w-3.5" aria-hidden="true" />
            历史
            {conversations.length > 1 ? (
              <span className="rounded-full bg-canvas px-1.5 py-0.5 text-[9px] leading-none text-muted">
                {conversations.length}
              </span>
            ) : null}
          </button>
          <button
            type="button"
            onClick={startNewConversation}
            disabled={busy}
            title="新建对话（保留已有历史）"
            className="inline-flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-[11px] font-medium text-muted transition hover:bg-black/5 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50 dark:hover:bg-white/[0.06]"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            新对话
          </button>
        </div>
        <p className="mx-auto mt-1 w-full max-w-4xl text-[11px] leading-5 text-faint">
          {chatModel
            ? `协助对话模型：${chatModel.providerName} / ${chatModel.modelLabel}`
            : "顶部没有可用的对话模型；本次会直接使用原始提示词。"}
          {assist && !chatModel ? " 可在顶部选择对话模型。" : ""}
        </p>
      </div>

      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="mx-auto w-full max-w-4xl px-4 py-5 sm:px-6">
          {turns.length === 0 && !busy ? (
            <div className="mx-auto max-w-md py-12 text-center">
              <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-accent-soft text-accent">
                {mode === "image" ? (
                  <ImageIcon className="h-6 w-6" aria-hidden="true" />
                ) : (
                  <Clapperboard className="h-6 w-6" aria-hidden="true" />
                )}
              </div>
              <h2 className="mt-4 text-base font-semibold text-ink">
                {mode === "image" ? "今天想画点什么？" : "今天想拍点什么？"}
              </h2>
              <p className="mt-2 text-xs leading-5 text-muted">
                {mode === "image"
                  ? "描述画面即可开始；生成后可以用一句话继续修改上一张图。"
                  : "描述镜头、动作和氛围；部分模型支持首帧、尾帧或首尾帧，生成后还可以继续修改上一段视频。"}
              </p>
              <p className="mt-3 text-[11px] leading-5 text-faint">
                生图/生视频使用你在 Lume 中配置的媒体模型；如果开启了提示词优化，会先用顶部选中的对话模型改写要求。
              </p>
            </div>
          ) : null}

          <div className="space-y-5">
            {turns.map((turn) => {
              if (turn.role === "user") {
                return (
                  <div key={turn.id} className="flex justify-end">
                    <div className="max-w-[88%] rounded-2xl rounded-br-md bg-bubble px-4 py-2.5 text-[15px] leading-7 text-ink shadow-sm">
                      {turn.referenceImages && turn.referenceImages.length > 0 ? (
                        <div className="mb-2 flex flex-wrap gap-1.5">
                          {turn.referenceImages.map((reference, index) => (
                            <button
                              key={reference.id ?? `${turn.id}-reference-${index}`}
                              type="button"
                              onClick={() =>
                                setReferencePreview({
                                  url: reference.fullUrl ?? reference.url,
                                  name: reference.name ?? reference.label,
                                })
                              }
                              aria-label={`查看原图：${reference.name ?? reference.label ?? `参考图 ${index + 1}`}`}
                              title="点击查看原图"
                              className="relative inline-flex h-11 w-11 shrink-0 cursor-zoom-in overflow-hidden rounded-lg border border-black/10 bg-black/5 transition hover:ring-2 hover:ring-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={reference.url}
                                alt={reference.name ?? reference.label ?? `参考图 ${index + 1}`}
                                className="h-full w-full object-cover"
                              />
                              {reference.label ? (
                                <span className="absolute inset-x-0 bottom-0 bg-black/55 px-1 py-0.5 text-center text-[9px] leading-tight text-white">
                                  {reference.label}
                                </span>
                              ) : null}
                            </button>
                          ))}
                        </div>
                      ) : null}
                      <p className="whitespace-pre-wrap break-words">{turn.text}</p>
                    </div>
                  </div>
                );
              }
              return (
                <div key={turn.id} className="flex items-start gap-3">
                  <div className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-[#7d6cfc] via-[#c56cf1] to-[#ffb36b] text-white shadow-sm">
                    <Sparkles className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-medium text-ink">Lume</span>
                      <span className="text-faint">{title}</span>
                      {turn.modelId ? (
                        <span className="rounded-full bg-canvas px-2 py-0.5 text-[10px] text-muted">
                          {turn.providerName ? `${turn.providerName} / ` : ""}
                          {turn.modelId}
                        </span>
                      ) : null}
                    </div>

                    {turn.prompt ? (
                      <details className="mt-2 rounded-xl border border-line/70 bg-canvas/60 px-3 py-2 text-[11px] leading-5 text-muted">
                        <summary className="cursor-pointer select-none text-[11px] font-medium text-ink">
                          使用的生成提示词
                        </summary>
                        <p className="mt-2 whitespace-pre-wrap break-words">{turn.prompt}</p>
                      </details>
                    ) : null}

                    {turn.note ? (
                      <p className="mt-2 rounded-xl bg-amber-500/[0.06] px-3 py-2 text-[11px] leading-5 text-amber-700 dark:text-amber-300">
                        {turn.note}
                      </p>
                    ) : null}

                    {turn.error ? (
                      <div
                        role="alert"
                        className="mt-2 flex items-start gap-2 rounded-xl border border-danger/20 bg-danger/[0.05] px-3 py-2.5 text-xs leading-5 text-danger"
                      >
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>{turn.error}</span>
                      </div>
                    ) : null}

                    {turn.files && turn.files.length > 0 ? (
                      <div className="mt-3 grid gap-3 sm:grid-cols-2">
                        {turn.files.map((file) => (
                          <div
                            key={file.id}
                            className="overflow-hidden rounded-2xl border border-line bg-surface shadow-sm"
                          >
                            {file.mime.startsWith("image/") ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setReferencePreview({ url: file.url, name: "生成的图片" })
                                }
                                className="block w-full cursor-zoom-in bg-canvas"
                              >
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                  src={file.url}
                                  alt="生成的图片"
                                  className="h-auto max-h-[32rem] w-full object-contain"
                                />
                              </button>
                            ) : (
                              <video
                                src={file.url}
                                controls
                                playsInline
                                preload="metadata"
                                className="aspect-video w-full bg-black object-contain"
                              >
                                无法播放这个视频。
                              </video>
                            )}
                            <div className="flex items-center justify-between gap-2 px-3 py-2 text-[11px] text-muted">
                              <span>{file.mime}</span>
                              <button
                                type="button"
                                onClick={() => void handleDownload(file)}
                                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 font-medium text-accent transition hover:bg-accent-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                              >
                                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                                下载
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>
                </div>
              );
            })}

            {busy ? (
              <div className="flex items-start gap-3">
                <div className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-[#7d6cfc] via-[#c56cf1] to-[#ffb36b] text-white shadow-sm">
                  <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-medium text-ink">Lume</span>
                    <span className="text-faint">{title}</span>
                  </div>
                  <p className="mt-2 text-xs leading-5 text-muted" role="status">
                    {status || "正在处理…"}
                  </p>
                  {promptReasoning ? (
                    <details
                      className="mt-2 rounded-xl border border-line/70 bg-canvas/60 px-3 py-2"
                      open={promptReasoningOpen}
                      onToggle={(event) =>
                        setPromptReasoningOpen(event.currentTarget.open)
                      }
                    >
                      <summary className="flex cursor-pointer list-none items-center gap-2 text-[11px] font-medium text-muted [&::-webkit-details-marker]:hidden">
                        <span>思考过程</span>
                        <span className="text-faint">
                          {livePrompt ? `${promptReasoning.length} 字` : "思考中…"}
                        </span>
                      </summary>
                      <p className="mt-1.5 max-h-40 overflow-y-auto whitespace-pre-wrap break-words border-t border-line/60 pt-1.5 text-xs leading-5 text-muted">
                        {promptReasoning}
                      </p>
                    </details>
                  ) : null}
                  {livePrompt ? (
                    <div className="mt-2 rounded-xl border border-line/70 bg-canvas/60 px-3 py-2">
                      <p className="text-[10px] font-medium uppercase tracking-[0.1em] text-faint">
                        提示词优化
                      </p>
                      <p className="mt-1 whitespace-pre-wrap break-words text-xs leading-5 text-muted">
                        {livePrompt}
                      </p>
                    </div>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      <div className="shrink-0 border-t border-line/70 bg-canvas/85 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur supports-[backdrop-filter]:bg-canvas/70 sm:px-6 sm:pb-5">
        <div className="mx-auto w-full max-w-4xl">
          {downloadNote ? (
            <div
              role="status"
              className="mb-2 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.06] px-3 py-2 text-xs leading-5 text-emerald-700 dark:text-emerald-300"
            >
              {downloadNote}
            </div>
          ) : null}
          {actionError ? (
            <div
              role="alert"
              className="mb-2 flex items-start gap-2 rounded-xl border border-danger/25 bg-danger/[0.05] px-3 py-2 text-xs leading-5 text-danger"
            >
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{actionError}</span>
            </div>
          ) : null}

          <div className="rounded-3xl border border-line bg-surface shadow-lift transition focus-within:border-accent/50 focus-within:shadow-[0_0_0_3px_rgb(var(--accent)/0.08)]">
            <div
              id="lume-media-params"
              className="border-b border-line/70 px-3.5 py-2.5 sm:px-4"
            >
              {paramsCollapsed ? (
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className="min-w-0 flex-1 truncate text-[10px] leading-5 text-faint"
                    title={paramsSummary}
                  >
                    {paramsSummary}
                  </span>
                  {paramsToggleButton}
                </div>
              ) : null}
              <div
                className="flex flex-wrap items-center gap-2"
                style={paramsCollapsed ? { display: "none" } : undefined}
              >
                {paramsToggleButton}
                {showImageRefs ? (
                  <>
                    <span className="text-[11px] font-medium text-muted">参考图</span>
                    <input
                      ref={imageInputRef}
                      id="lume-image-ref-input"
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      multiple
                      className="hidden"
                      onChange={(event) => {
                        const files = event.currentTarget.files;
                        void handleImageFiles(files);
                        event.currentTarget.value = "";
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => imageInputRef.current?.click()}
                      disabled={busy || imageRefs.length >= selectedSpec.maxRefs}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-canvas px-2.5 text-[11px] font-medium text-ink transition hover:border-accent/40 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                      添加
                    </button>
                    <span className="text-[10px] text-faint">
                      {selectedSpec.editOnly ? "必需" : "可选"} · 最多 {selectedSpec.maxRefs} 张
                    </span>
                    {imageRefs.map((ref) => (
                      <span
                        key={ref.id}
                        className="relative inline-flex h-12 w-12 overflow-hidden rounded-lg border border-line bg-canvas"
                        title={ref.name}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={ref.dataUrl} alt={ref.name} className="h-full w-full object-cover" />
                        <button
                          type="button"
                          onClick={() =>
                            setImageRefs((previous) =>
                              previous.filter((item) => item.id !== ref.id),
                            )
                          }
                          disabled={busy}
                          aria-label={`移除参考图 ${ref.name}`}
                          className="absolute right-0 top-0 grid h-4 w-4 place-items-center rounded-bl bg-black/55 text-white transition hover:bg-danger disabled:opacity-50"
                        >
                          <X className="h-2.5 w-2.5" aria-hidden="true" />
                        </button>
                      </span>
                    ))}
                    {showPreviousToggle ? (
                      <label className="inline-flex cursor-pointer items-center gap-1 text-[11px] text-muted">
                        <input
                          type="checkbox"
                          checked={continuePrevious}
                          disabled={busy}
                          onChange={(event) => setContinuePrevious(event.target.checked)}
                          className="h-3.5 w-3.5 accent-accent"
                        />
                        继续修改上一张
                      </label>
                    ) : null}
                  </>
                ) : null}

                {showVideoSourceSwitch ? (
                  <div className="flex w-full flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-medium text-muted">生成方式</span>
                    <div
                      role="group"
                      aria-label="视频生成方式"
                      className="inline-flex rounded-lg border border-line bg-canvas p-0.5"
                    >
                      <button
                        type="button"
                        aria-pressed={effectiveVideoSource === "text"}
                        onClick={() => handleVideoSourceChange("text")}
                        disabled={busy}
                        className={clsx(
                          "rounded-md px-2.5 py-1 text-[11px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50",
                          effectiveVideoSource === "text"
                            ? "bg-accent-soft text-accent"
                            : "text-muted hover:text-ink",
                        )}
                      >
                        文字
                      </button>
                      {canUseVideoFrames ? (
                        <button
                          type="button"
                          aria-pressed={effectiveVideoSource === "frames"}
                          onClick={() => handleVideoSourceChange("frames")}
                          disabled={busy}
                          className={clsx(
                            "rounded-md px-2.5 py-1 text-[11px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50",
                            effectiveVideoSource === "frames"
                              ? "bg-accent-soft text-accent"
                              : "text-muted hover:text-ink",
                          )}
                        >
                          {selectedSpec.firstLastFrames ? "首尾帧" : "首帧"}
                        </button>
                      ) : null}
                      {canUseVideoReferences ? (
                        <button
                          type="button"
                          aria-pressed={effectiveVideoSource === "references"}
                          onClick={() => handleVideoSourceChange("references")}
                          disabled={busy}
                          className={clsx(
                            "rounded-md px-2.5 py-1 text-[11px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50",
                            effectiveVideoSource === "references"
                              ? "bg-accent-soft text-accent"
                              : "text-muted hover:text-ink",
                          )}
                        >
                          参考图
                        </button>
                      ) : null}
                    </div>
                    <span className="text-[10px] text-faint">
                      {effectiveVideoSource === "text"
                        ? "不使用图片参考"
                        : effectiveVideoSource === "frames"
                          ? "首帧/尾帧锁定开场与结尾"
                          : "参考图引导主体或场景，不锁定首帧"}
                    </span>
                  </div>
                ) : null}

                {showVideoFrames ? (
                  <>
                    <span className="text-[11px] font-medium text-muted">参考帧</span>
                    <input
                      ref={firstFrameInputRef}
                      id="lume-first-frame-input"
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      className="hidden"
                      onChange={(event) => {
                        const files = event.currentTarget.files;
                        void handleFrameFile(files, "first");
                        event.currentTarget.value = "";
                      }}
                    />
                    <input
                      ref={lastFrameInputRef}
                      id="lume-last-frame-input"
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      className="hidden"
                      onChange={(event) => {
                        const files = event.currentTarget.files;
                        void handleFrameFile(files, "last");
                        event.currentTarget.value = "";
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => firstFrameInputRef.current?.click()}
                      disabled={busy}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-canvas px-2.5 text-[11px] font-medium text-ink transition hover:border-accent/40 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                      {firstFrame ? "更换首帧" : "首帧"}
                    </button>
                    {selectedSpec.firstLastFrames ? (
                      <button
                        type="button"
                        onClick={() => lastFrameInputRef.current?.click()}
                        disabled={busy}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-canvas px-2.5 text-[11px] font-medium text-ink transition hover:border-accent/40 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                        {lastFrame ? "更换尾帧" : "尾帧"}
                      </button>
                    ) : null}
                    {firstFrame ? (
                      <span className="relative inline-flex h-12 w-12 overflow-hidden rounded-lg border border-line bg-canvas" title="首帧">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={firstFrame.dataUrl} alt="首帧" className="h-full w-full object-cover" />
                        <button
                          type="button"
                          onClick={() => setFirstFrame(null)}
                          disabled={busy}
                          aria-label="移除首帧"
                          className="absolute right-0 top-0 grid h-4 w-4 place-items-center rounded-bl bg-black/55 text-white transition hover:bg-danger disabled:opacity-50"
                        >
                          <X className="h-2.5 w-2.5" aria-hidden="true" />
                        </button>
                      </span>
                    ) : null}
                    {lastFrame ? (
                      <span className="relative inline-flex h-12 w-12 overflow-hidden rounded-lg border border-line bg-canvas" title="尾帧">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={lastFrame.dataUrl} alt="尾帧" className="h-full w-full object-cover" />
                        <button
                          type="button"
                          onClick={() => setLastFrame(null)}
                          disabled={busy}
                          aria-label="移除尾帧"
                          className="absolute right-0 top-0 grid h-4 w-4 place-items-center rounded-bl bg-black/55 text-white transition hover:bg-danger disabled:opacity-50"
                        >
                          <X className="h-2.5 w-2.5" aria-hidden="true" />
                        </button>
                      </span>
                    ) : null}
                    <span className="text-[10px] text-faint">
                      {selectedSpec.firstLastFrames ? "支持首帧、尾帧或首尾帧" : "这个模型只支持首帧参考"}
                      ；使用参考帧时自动保持原图比例
                    </span>
                  </>
                ) : null}
                {showVideoReferences ? (
                  <>
                    <span className="text-[11px] font-medium text-muted">参考图</span>
                    <input
                      ref={videoReferenceInputRef}
                      id="lume-video-reference-input"
                      type="file"
                      multiple
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      className="hidden"
                      onChange={(event) => {
                        const files = event.currentTarget.files;
                        void handleVideoReferenceFiles(files);
                        event.currentTarget.value = "";
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => videoReferenceInputRef.current?.click()}
                      disabled={
                        busy ||
                        videoRefs.length >= (selectedSpec.referenceVideo?.maxImages ?? 0)
                      }
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-canvas px-2.5 text-[11px] font-medium text-ink transition hover:border-accent/40 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                      添加
                    </button>
                    <span className="text-[10px] text-faint">
                      人物 / 物体 / 场景参考，不锁定首帧 · 最多{" "}
                      {selectedSpec.referenceVideo?.maxImages ?? 0} 张
                    </span>
                    {videoRefs.map((reference, index) => (
                      <span
                        key={reference.id}
                        className="relative inline-flex h-12 w-12 overflow-hidden rounded-lg border border-line bg-canvas"
                        title={reference.name}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={reference.dataUrl}
                          alt={`视频参考图 ${index + 1}`}
                          className="h-full w-full object-cover"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setVideoRefs((previous) =>
                              previous.filter((item) => item.id !== reference.id),
                            )
                          }
                          disabled={busy}
                          aria-label={`移除视频参考图 ${index + 1}`}
                          className="absolute right-0 top-0 grid h-4 w-4 place-items-center rounded-bl bg-black/55 text-white transition hover:bg-danger disabled:opacity-50"
                        >
                          <X className="h-2.5 w-2.5" aria-hidden="true" />
                        </button>
                      </span>
                    ))}
                  </>
                ) : null}
                {showVideoEditToggle ? (
                  <label className="inline-flex cursor-pointer items-center gap-1 text-[11px] text-muted">
                    <input
                      type="checkbox"
                      checked={continuePrevious}
                      disabled={busy || hasVideoFrames || hasVideoReferences}
                      onChange={(event) => setContinuePrevious(event.target.checked)}
                      className="h-3.5 w-3.5 accent-accent"
                    />
                    继续修改上一段视频
                  </label>
                ) : null}
                {isEditingVideo ? (
                  <span className="w-full text-[10px] leading-4 text-faint">
                    将基于上一段视频修改；输出继承原视频的时长、比例和清晰度，源视频最长 8.7 秒。取消勾选后可切换为文字、首尾帧或参考图方式。
                  </span>
                ) : null}
              </div>

              <div
                className="mt-2 flex flex-wrap gap-2"
                style={paramsCollapsed ? { display: "none" } : undefined}
              >
                {mode === "image" && (selectedSpec.ratios.length > 0 || selectedSpec.autoAspect) ? (
                  <label className="flex items-center gap-1.5 text-[11px] text-muted">
                    比例
                    <select
                      value={effectiveParams.aspect}
                      onChange={(event) =>
                        setParams((previous) => ({ ...previous, aspect: event.target.value }))
                      }
                      disabled={busy}
                      className="h-8 rounded-lg border border-line bg-canvas px-2 text-[11px] text-ink outline-none focus:border-accent focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50"
                    >
                      {selectedSpec.autoAspect ? (
                        <option value="auto">
                          {willUseImageReference ? "保持参考图比例（自动）" : "自动"}
                        </option>
                      ) : null}
                      {selectedSpec.ratios.map((value) => (
                        <option key={value} value={value}>{value}</option>
                      ))}
                    </select>
                  </label>
                ) : null}
                {mode === "image" && selectedSpec.ratios.length === 0 && selectedSpec.sizes.length > 0 ? (
                  <label className="flex items-center gap-1.5 text-[11px] text-muted">
                    尺寸
                    <select
                      value={effectiveParams.size}
                      onChange={(event) =>
                        setParams((previous) => ({ ...previous, size: event.target.value }))
                      }
                      disabled={busy}
                      className="h-8 rounded-lg border border-line bg-canvas px-2 text-[11px] text-ink outline-none focus:border-accent focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50"
                    >
                      {selectedSpec.sizes.map((value) => (
                        <option key={value} value={value}>{value}</option>
                      ))}
                    </select>
                  </label>
                ) : null}
                {mode === "video" && selectedSpec.ratios.length > 0 ? (
                  <label className="flex items-center gap-1.5 text-[11px] text-muted">
                    比例
                    <select
                      value={hasVideoFrames || isEditingVideo ? "" : effectiveParams.aspect}
                      onChange={(event) =>
                        setParams((previous) => ({ ...previous, aspect: event.target.value }))
                      }
                      disabled={busy || hasVideoFrames || isEditingVideo}
                      className="h-8 rounded-lg border border-line bg-canvas px-2 text-[11px] text-ink outline-none focus:border-accent focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50"
                    >
                      {hasVideoFrames ? (
                        <option value="">保持原图比例（自动）</option>
                      ) : isEditingVideo ? (
                        <option value="">继承原视频比例</option>
                      ) : null}
                      {selectedSpec.ratios.map((value) => (
                        <option key={value} value={value}>{value}</option>
                      ))}
                    </select>
                  </label>
                ) : null}
                {selectedSpec.qualities.length > 0 ? (
                  <label className="flex items-center gap-1.5 text-[11px] text-muted">
                    质量
                    <select
                      value={effectiveParams.quality}
                      onChange={(event) =>
                        setParams((previous) => ({ ...previous, quality: event.target.value }))
                      }
                      disabled={busy}
                      className="h-8 rounded-lg border border-line bg-canvas px-2 text-[11px] text-ink outline-none focus:border-accent focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50"
                    >
                      {selectedSpec.qualities.map((value) => (
                        <option key={value} value={value}>{value}</option>
                      ))}
                    </select>
                  </label>
                ) : null}
                {activeVideoResolutions.length > 0 ? (
                  <label className="flex items-center gap-1.5 text-[11px] text-muted">
                    清晰度
                    <select
                      value={effectiveParams.resolution}
                      onChange={(event) =>
                        setParams((previous) => ({ ...previous, resolution: event.target.value }))
                      }
                      disabled={busy || isEditingVideo}
                      className="h-8 rounded-lg border border-line bg-canvas px-2 text-[11px] text-ink outline-none focus:border-accent focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50"
                    >
                      {activeVideoResolutions.map((value) => (
                        <option key={value} value={value}>{value}</option>
                      ))}
                    </select>
                  </label>
                ) : null}
                {mode === "image" && selectedSpec.maxN > 1 ? (
                  <label className="flex items-center gap-1.5 text-[11px] text-muted">
                    张数
                    <select
                      value={effectiveParams.n}
                      onChange={(event) =>
                        setParams((previous) => ({ ...previous, n: Number(event.target.value) }))
                      }
                      disabled={busy}
                      className="h-8 rounded-lg border border-line bg-canvas px-2 text-[11px] text-ink outline-none focus:border-accent focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50"
                    >
                      {Array.from({ length: selectedSpec.maxN }, (_, index) => index + 1).map((value) => (
                        <option key={value} value={value}>{value}</option>
                      ))}
                    </select>
                  </label>
                ) : null}
                {mode === "video" && activeVideoDurationRange ? (
                  <label className="flex items-center gap-1.5 text-[11px] text-muted">
                    时长
                    <select
                      value={effectiveParams.duration}
                      onChange={(event) =>
                        setParams((previous) => ({ ...previous, duration: Number(event.target.value) }))
                      }
                      disabled={busy || isEditingVideo}
                      className="h-8 rounded-lg border border-line bg-canvas px-2 text-[11px] text-ink outline-none focus:border-accent focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50"
                    >
                      {Array.from(
                        { length: activeVideoDurationRange.max - activeVideoDurationRange.min + 1 },
                        (_, index) => activeVideoDurationRange.min + index,
                      ).map((value) => (
                        <option key={value} value={value}>{value} 秒</option>
                      ))}
                    </select>
                  </label>
                ) : null}
              </div>
            </div>

            <label htmlFor={`lume-${mode}-prompt`} className="sr-only">
              {mode === "image" ? "输入生图要求" : "输入生视频要求"}
            </label>
            <textarea
              id={`lume-${mode}-prompt`}
              ref={promptInputRef}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={handleKeyDown}
              rows={1}
              disabled={busy}
              placeholder={
                mode === "image"
                  ? "描述你想生成的画面，或一句话修改上一张图…"
                  : isEditingVideo
                    ? "描述要对上一段视频做的修改…"
                    : "描述镜头、动作和氛围，或修改上一段视频…"
              }
              className="max-h-[132px] min-h-[48px] w-full resize-none overflow-y-auto bg-transparent px-4 pb-2 pt-3 text-[15px] leading-7 text-ink placeholder:text-faint focus:outline-none disabled:opacity-60 sm:px-5"
              aria-label={mode === "image" ? "生图要求" : "生视频要求"}
            />

            <div className="flex flex-wrap items-center justify-between gap-2 px-3 pb-2.5 sm:px-4">
              <span className="text-[11px] text-faint">
                Enter 开始 · Shift + Enter 换行
              </span>
              <div className="ml-auto flex items-center gap-2">
                {busy ? (
                  <button
                    type="button"
                    onClick={handleStop}
                    className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-sm font-medium text-ink transition hover:border-danger/40 hover:bg-danger/[0.06] hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger"
                  >
                    <Square className="h-3.5 w-3.5" fill="currentColor" aria-hidden="true" />
                    停止
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleGenerate()}
                    disabled={submitDisabled}
                    className={clsx(
                      "inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface",
                      submitDisabled
                        ? "cursor-not-allowed bg-accent/15 text-accent/50"
                        : "bg-accent text-white shadow-sm hover:brightness-110",
                    )}
                  >
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    {mode === "image" ? "生图" : isEditingVideo ? "编辑视频" : "生视频"}
                  </button>
                )}
              </div>
            </div>
          </div>

          <p className="mt-2 text-center text-[11px] leading-5 text-faint">
            生成结果会自动保存为可下载文件；修改内容时请核对效果和用量。
          </p>
        </div>
      </div>
    </div>
  );
}

async function sleep(ms: number, signal: AbortSignal): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(resolve, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    };
    if (signal.aborted) {
      onAbort();
      return;
    }
    signal.addEventListener("abort", onAbort, { once: true });
  });
}
