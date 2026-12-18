export type Role = "user" | "assistant";

export type MessageStatus = "streaming" | "done" | "error" | "stopped";

export interface ChatFile {
  id: string;
  url: string;
  name: string;
  mime: string;
  bytes: number;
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
  /** A user message sent while the previous reply was still streaming. */
  interjected?: boolean;
  timing?: ChatTiming;
  files?: ChatFile[];
  attachments?: ChatFile[];
}

export interface Conversation {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messages: ChatMessage[];
}

export type Theme = "light" | "dark" | "system";

export type UpdateChannel = "stable" | "beta";

export type AppMode = "chat" | "image" | "video";

export type ProviderApiStyle = "chat" | "responses" | "messages";

export interface Settings {
  providerId: string;
  model: string;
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
  systemPrompt: string;
  theme: Theme;
  /** Force a desktop-width layout and fit it to the current screen. */
  desktopMode: boolean;
}

export interface ModelOption {
  id: string;
  label: string;
  description?: string;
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
    maxTokens: number;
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
  maxN: number;
  maxRefs: number;
  editOnly: boolean;
  firstLastFrames: boolean;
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

export interface ApiChatMessage {
  role: Role;
  content: string;
  attachments?: Array<{ id: string; name: string }>;
}
