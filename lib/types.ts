export type Role = "user" | "assistant";

export type MessageStatus = "streaming" | "done" | "error" | "stopped";

export interface ChatFile {
  id: string;
  url: string;
  name: string;
  mime: string;
  bytes: number;
  /** Where the file came from (chat attachment, generated image/video, document...). */
  source?: "chat" | "image" | "video" | "document" | "local";
  /** Native app-private generated file id (starts with "gen-"). */
  nativeId?: string;
}

export type ToolCallStatus =
  | "awaiting_permission"
  | "running"
  | "done"
  | "failed"
  | "denied"
  | "cancelled";

/** One tool/action invocation made by the model while producing an answer. */
export interface ToolCallRecord {
  id: string;
  name: string;
  arguments: string;
  status: ToolCallStatus;
  /** Short human-readable summary of what the call did. */
  summary?: string;
  /** Full textual output returned to the model. */
  result?: string;
  error?: string;
  createdAt: number;
  finishedAt?: number;
  permission?: "once" | "turn";
}

export interface ChatTiming {
  firstByteMs: number | null;
  firstDeltaMs: number | null;
  totalMs: number;
}

export interface ChatMessage {
  id: string;
  role: Role;
  content: string;
  /** Model reasoning / thinking content, shown separately from the answer. */
  reasoning?: string;
  createdAt: number;
  status?: MessageStatus;
  error?: string;
  /** A partial assistant reply that the user interrupted with a new message. */
  interrupted?: boolean;
  /** An approved task plan summary or execution step. */
  planRecord?: boolean;
  /** A user message sent while the previous reply was still streaming. */
  interjected?: boolean;
  /** Skill used for this user message, if any. */
  skillId?: string;
  /** All skills applied to this message (primary first), for regeneration. */
  skillIds?: string[];
  timing?: ChatTiming;
  files?: ChatFile[];
  attachments?: ChatFile[];
  /** Tool calls performed for this assistant turn. */
  toolCalls?: ToolCallRecord[];
}

export interface Conversation {
  id: string;
  kind: ConversationKind;
  title: string;
  createdAt: number;
  updatedAt: number;
  archived?: boolean;
  /** Pinned conversations sort before other conversations in the sidebar. */
  pinned?: boolean;
  /** Free-form user labels used by sidebar search and filtering. */
  tags?: string[];
  /** Skill ids explicitly selected for this conversation (in priority order). */
  skillIds?: string[];
  /** Rolling summary of messages before compactedCount (plain text). */
  summary?: string;
  /** Number of leading messages already folded into summary. */
  compactedCount?: number;
  messages: ChatMessage[];
  /** Image/video generation turns (empty for chat conversations). */
  turns: MediaTurn[];
}

export type ConversationKind = "chat" | "image" | "video";

export interface MediaTurnReference {
  id?: string;
  url: string;
  fullUrl?: string;
  name?: string;
  label?: string;
}

export interface MediaTurn {
  id: string;
  role: Role;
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

export interface MediaLibraryItem {
  id: string;
  kind: "image" | "video";
  file: MediaFile;
  prompt?: string;
  note?: string;
  providerName?: string;
  modelId?: string;
  conversationId?: string;
  createdAt: number;
}

export interface Skill {
  id: string;
  name: string;
  description: string;
  prompt: string;
  keywords: string[];
  defaultProviderId?: string;
  defaultModel?: string;
  /** Plugins this skill depends on (for example virtual runtime / LibreOffice). */
  requiredPlugins?: string[];
  builtin?: boolean;
  enabled: boolean;
  createdAt: number;
  updatedAt: number;
}

export type ReplyStyle = "default" | "concise" | "detailed" | "friendly";

export type PermissionPolicy = "ask" | "always" | "deny";

export interface AuthorizedDirectory {
  uri: string;
  name: string;
  addedAt: number;
}

export type Theme = "light" | "dark" | "system";

export type UpdateChannel = "stable" | "beta";

export type AppMode = "chat" | "image" | "video";

export type ProviderApiStyle = "chat" | "responses" | "messages";

export type ReasoningEffort = "auto" | "none" | "low" | "high" | "max";

export interface Settings {
  providerId: string;
  model: string;
  /** Reasoning effort passed to the selected provider when supported. */
  reasoningEffort?: ReasoningEffort;
  /** Approximate context window of the active chat model, in tokens. */
  contextWindowTokens?: number;
  /** Automatically summarize old history when context usage gets high. */
  autoCompact?: boolean;
  /** Retries for failed initial attempts (before any output arrives). */
  chatRetries?: number;
  /** Fallback model used when the primary model fails without output. */
  fallbackProviderId?: string;
  fallbackModel?: string;
  /** Undefined means "use the built-in default". */
  temperature?: number;
  /** Idle timeout while streaming a chat reply, in seconds. */
  chatIdleTimeoutSec?: number;
  /** Maximum wait for a single image-generation request, in seconds. */
  imageTimeoutSec?: number;
  /** Optional update source URL (GitHub Release API or version JSON/text). */
  updateSource?: string;
  /** Which release channel to check for updates. */
  updateChannel?: UpdateChannel;
  /** Optional in-app privacy mode: hides conversation titles and shared content. */
  privacyMode?: boolean;
  /** Interface text scale multiplier (1 = default). */
  fontScale?: number;
  /** Reply style preset layered into the system prompt. */
  replyStyle?: ReplyStyle;
  /** How file read/modify capabilities ask for permission (Stage 3). */
  fileReadPolicy?: PermissionPolicy;
  fileWritePolicy?: PermissionPolicy;
  /** Sort order of the global media library. */
  mediaLibraryOrder?: "newest" | "oldest";
  systemPrompt: string;
  theme: Theme;
  /** Force a desktop-width layout and fit it to the current screen. */
  desktopMode: boolean;
}

export type ModelUse = ConversationKind | "audio" | "other";
export type MediaTransport = "data-url" | "base64" | "url" | "file" | "asset";
export interface MediaOverrides {
  protocol?: string;
  transport?: MediaTransport;
  text?: CapabilitySetting;
  references?: CapabilitySetting;
  first?: CapabilitySetting;
  last?: CapabilitySetting;
  pair?: CapabilitySetting;
  edit?: CapabilitySetting;
  maxImages?: number;
  maxN?: number;
  minSeconds?: number;
  maxSeconds?: number;
  ratios?: string[];
  resolutions?: string[];
  qualities?: string[];
  sizes?: string[];
}

export interface ModelRouting {
  uses?: ModelUse[];
  chat?: ProviderApiStyle;
  image?: MediaOverrides;
  video?: MediaOverrides;
}

export interface ModelOption {
  /** Resolved chat protocol in the selectable model list. */
  chatApiStyle?: ProviderApiStyle;
  routing?: ModelRouting;
  declared?: ModelRouting & { capabilities?: ModelCapabilities; endpoints?: string[] };
  verified?: ModelRouting;
  disabled?: boolean;
  id: string;
  label: string;
  description?: string;
  /** User-overridden capabilities. Missing fields use the model heuristics. */
  capabilities?: ModelCapabilities;
}

export type CapabilitySetting = "auto" | "on" | "off";

export interface ModelCapabilities {
  vision?: CapabilitySetting;
  tools?: CapabilitySetting;
  reasoning?: CapabilitySetting;
}

export interface ProviderRecord {
  id: string;
  name: string;
  baseUrl: string;
  apiStyle: ProviderApiStyle;
  hasKey: boolean;
  models: ModelOption[];
  createdAt: number;
  updatedAt: number;
}

export interface ProviderModelGroup {
  id: string;
  name: string;
  models: ModelOption[];
}

export interface ModelsResponse {
  providers: ProviderModelGroup[];
  defaultSelection: { providerId: string; model: string } | null;
  configured: boolean;
  defaults: {
    temperature: number;
  };
  limits: {
    maxMessages: number;
    maxMessageChars: number;
    maxTotalChars: number;
    maxSystemPromptChars: number;
  };
}

export interface ProviderModelsResponse {
  models: string[];
  notice?: string;
}

export interface MediaModelOption extends ModelOption {
  kind: "image" | "video";
  protocol: string;
  ratios: string[];
  sizes: string[];
  aspectSizes: Record<string, string>;
  qualities: string[];
  resolutions: string[];
  duration?: { min: number; max: number; default: number };
  durations?: number[];
  maxN: number;
  maxRefs: number;
  editOnly: boolean;
  firstLastFrames: boolean;
  firstFrame?: boolean;
  pairedFrames?: boolean;
  requiresFirstForLast?: boolean;
  maxVideoImageBytes?: number;
  maxVideoRequestBytes?: number;
  textVideo?: boolean;
  transport?: MediaTransport;
  supportsEdit: boolean;
  autoAspect: boolean;
  referenceVideo?: {
    maxImages: number;
    duration?: { min: number; max: number; default: number };
    resolutions: string[];
  };
}

export interface MediaProviderGroup {
  id: string;
  name: string;
  models: MediaModelOption[];
}

export interface MediaSelection {
  providerId: string;
  model: string;
}

export interface MediaFile {
  id: string;
  url: string;
  mime: string;
  bytes: number;
}

export interface MediaModelsResponse {
  pending?: Array<{ providerId: string; name: string; model: ModelOption; kind: "image" | "video"; reason: string }>;
  providers: MediaProviderGroup[];
  defaultImage: MediaSelection | null;
  defaultVideo: MediaSelection | null;
  defaults: {
    imageCount: number;
    videoDuration: number;
  };
  limits: {
    promptBytes: number;
    maxImageBytes: number;
    maxVideoBytes: number;
  };
}

export interface ApiError {
  error?: {
    code?: string;
    message?: string;
  };
}

export interface ChatStreamEvent {
  type: "delta" | "done" | "error" | "file";
  text?: string;
  message?: string;
  file?: ChatFile;
}

export type AnthropicThinkingBlock =
  | { type: "thinking"; thinking: string; signature: string }
  | { type: "redacted_thinking"; data: string };

export interface ResponsesReasoningItem {
  type: "reasoning";
  id: string;
  summary: unknown[];
  encrypted_content?: string;
}

export interface ApiChatMessage {
  role: Role | "tool";
  content: string;
  attachments?: Array<{ id: string; name: string }>;
  /** Tool calls requested by an assistant message. */
  toolCalls?: Array<{ id: string; name: string; arguments: string }>;
  /** Opaque provider blocks for the current tool loop. Never persisted. */
  anthropicThinking?: AnthropicThinkingBlock[];
  responsesReasoning?: ResponsesReasoningItem[];
  deepseekReasoning?: string;
  /** Tool result linkage for role "tool". */
  toolCallId?: string;
  name?: string;
}
