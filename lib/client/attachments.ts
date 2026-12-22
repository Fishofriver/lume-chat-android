import mammoth from "mammoth";
import JSZip from "jszip";
import * as XLSX from "xlsx";

import { LumeFiles } from "@/lib/client/files";
import {
  LumeHttp,
  newRequestId,
  type NativeJsonResult,
} from "@/lib/client/http";
import {
  getStoredProvider,
  listProviderMetas,
  type StoredProvider,
} from "@/lib/client/providers";
import {
  buildUpstreamBody,
  extractFullText,
  extractUpstreamError,
  providerAuthHeaders,
  upstreamEndpoint,
  type ApiStyle,
  type UpstreamImage,
  type UpstreamMessage,
} from "@/lib/client/upstream";
import { chatModel, chatProtocol, chatCapabilities, identifyModel } from "@/lib/client/model-routing";
import { modelSupportsVision } from "@/lib/client/model-capabilities";
import type { ApiChatMessage, ModelOption } from "@/lib/types";

const MAX_ATTACHMENTS_PER_MESSAGE = 8;
const MAX_IMAGES = 6;
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_TEXT_BUDGET = 30000;
const MAX_TEXT_PER_ATTACHMENT = 12000;
const MAX_VIDEO_SECONDS = 300;
const MAX_VIDEO_FRAMES = 4;
const MAX_VISION_TEXT = 6000;
const CACHE_KEY = "lume.attachment.cache.v1";

const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "webp", "gif", "bmp"]);
const AUDIO_EXTENSIONS = new Set(["mp3", "wav", "m4a", "aac", "ogg", "flac"]);
const VIDEO_EXTENSIONS = new Set(["mp4", "mov", "webm", "mkv", "m4v"]);
const TEXT_EXTENSIONS: Record<string, string> = {
  txt: "文本内容",
  md: "Markdown",
  markdown: "Markdown",
  csv: "CSV",
  json: "JSON",
};
const DOCUMENT_EXTENSIONS = new Set(["pdf", "docx", "xlsx", "pptx"]);

const VISION_PRIORITY: RegExp[] = [
  /Qwen3-VL-32B-Instruct/i,
  /Qwen3-VL-8B-Instruct/i,
  /Qwen3-VL/i,
  /Qwen3-Omni/i,
  /deepseek[^/]*(?:v4|flash|vl|vision)/i,
  /gpt-6/i,
  /gpt-5/i,
  /gpt-4o/i,
  /gpt-4\.1/i,
  /grok-4/i,
  /grok-3/i,
  /gemini/i,
  /claude-(?:3|4)/i,
  /vision/i,
];

const ASR_PATTERNS: RegExp[] = [
  /FunAudioLLM\/SenseVoiceSmall/i,
  /Qwen3-ASR/i,
  /XingChenASR/i,
  /SenseVoice/i,
  /whisper/i,
  /(^|\/)ASR/i,
];

const IMAGE_DESCRIPTION_INSTRUCTION =
  "请分析这张用户上传的附件图片。客观描述画面主体、场景、动作、颜色和构图；逐字列出图中清晰可辨的文字。看不清的内容请标注为不确定，不要编造。";

type AttachmentKind = "image" | "audio" | "video" | "document" | "unknown";

interface VisionChoice {
  provider: StoredProvider;
  model: string;
}

interface AttachmentBytes {
  base64: string;
  mime: string;
  bytes: number;
}

interface CachedText {
  label: string;
  text: string;
}

interface CacheRecord {
  text?: CachedText;
  vision?: string;
  transcript?: string;
}

const ephemeralAttachments = new Map<string, AttachmentBytes>();
let cache: Record<string, CacheRecord> | null = null;

export function registerEphemeralAttachment(
  id: string,
  base64: string,
  mime: string,
  bytes: number,
): void {
  ephemeralAttachments.set(id, { base64, mime, bytes });
}

export function unregisterEphemeralAttachment(id: string): void {
  ephemeralAttachments.delete(id);
}

function readCache(): Record<string, CacheRecord> {
  if (cache) return cache;
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    cache =
      parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, CacheRecord>)
        : {};
  } catch {
    cache = {};
  }
  return cache;
}

function writeCache(): void {
  if (!cache) return;
  try {
    const entries = Object.entries(cache);
    if (entries.length > 80) {
      for (const [key] of entries.slice(0, entries.length - 80)) {
        delete cache[key];
      }
    }
    localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
  } catch {
    /* Cache writes are best-effort. */
  }
}

function entryFor(id: string): CacheRecord {
  const map = readCache();
  map[id] = map[id] ?? {};
  return map[id];
}

function safeExtension(value: string | undefined): string {
  const cleaned = (value ?? "").split(/[?#]/)[0].split(/[\\/]/).pop() ?? "";
  const dot = cleaned.lastIndexOf(".");
  return dot >= 0 ? cleaned.slice(dot + 1).toLowerCase() : "";
}

function attachmentExtension(id: string, name: string | undefined): string {
  return safeExtension(name) || safeExtension(id);
}

function attachmentKind(extension: string): AttachmentKind {
  if (IMAGE_EXTENSIONS.has(extension)) return "image";
  if (AUDIO_EXTENSIONS.has(extension)) return "audio";
  if (VIDEO_EXTENSIONS.has(extension)) return "video";
  if (DOCUMENT_EXTENSIONS.has(extension) || extension in TEXT_EXTENSIONS) {
    return "document";
  }
  return "unknown";
}

function displayName(name: string | undefined, fallback: string): string {
  const cleaned = (name || fallback)
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .split(/[\\/]/)
    .pop()
    ?.trim();
  return (cleaned || fallback).slice(0, 140);
}

function clipText(text: string, perAttachment: number, budget: number): string {
  const max = Math.min(perAttachment, budget);
  if (max <= 0) return "";
  if (text.length <= max) return text;
  const suffix = "\n（内容过长，已截断）";
  if (max <= suffix.length) return text.slice(0, max);
  return `${text.slice(0, max - suffix.length).trimEnd()}${suffix}`;
}

function errorDetail(error: unknown): string {
  return error instanceof Error ? error.message : String(error ?? "未知错误");
}

function bytesFromBase64(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function loadAttachment(id: string): Promise<AttachmentBytes> {
  const local = ephemeralAttachments.get(id);
  if (local) return local;
  if (!/^up-[0-9a-zA-Z-]+\.[a-z0-9]+$/i.test(id)) {
    throw new Error("附件已失效，无法读取。");
  }
  try {
    return await LumeFiles.readAttachmentBase64({ id });
  } catch {
    throw new Error("附件已失效，无法读取。");
  }
}

function modelVisionCapable(model: ModelOption, provider: StoredProvider): boolean {
  return chatModel(model, provider.baseUrl) && modelSupportsVision(model.id, model.label, chatCapabilities(model));
}

function currentVisionChoice(
  providers: StoredProvider[],
  providerId: string | undefined,
  modelId: string | undefined,
): VisionChoice | null {
  if (!providerId || !modelId) return null;
  const provider = providers.find((item) => item.id === providerId);
  if (!provider || !provider.apiKey.trim()) return null;
  const model = provider.models.find((item) => item.id === modelId);
  if (!model || !modelVisionCapable(model, provider)) return null;
  return { provider, model: modelId };
}

function findVisionChoices(
  providers: StoredProvider[],
  providerId: string | undefined,
  modelId: string | undefined,
  options: { excludeCurrent?: boolean } = {},
): VisionChoice[] {
  const available = providers.filter((provider) => provider.apiKey.trim());
  const out: VisionChoice[] = [];
  const seen = new Set<string>();
  const push = (choice: VisionChoice | null) => {
    if (!choice) return;
    if (
      options.excludeCurrent &&
      choice.provider.id === providerId &&
      choice.model === modelId
    ) {
      return;
    }
    const key = `${choice.provider.id}\u0000${choice.model}`;
    if (seen.has(key)) return;
    seen.add(key);
    const model = choice.provider.models.find(entry => entry.id === choice.model)!;
    const apiStyle = chatProtocol(model, choice.provider.apiStyle);
    out.push({ ...choice, provider: { ...choice.provider, apiStyle } });
  };
  const current = currentVisionChoice(providers, providerId, modelId);
  if (!options.excludeCurrent) push(current);
  const visionProviders = available.map(provider => ({
    ...provider, models: provider.models.filter(model => modelVisionCapable(model, provider)),
  }));
  for (const pattern of VISION_PRIORITY) {
    for (const provider of visionProviders) {
      for (const model of provider.models) {
        if (pattern.test(`${model.id} ${model.label}`)) {
          push({ provider, model: model.id });
        }
      }
    }
  }
  for (const provider of visionProviders) {
    for (const model of provider.models) {
      push({ provider, model: model.id });
    }
  }
  return out;
}

function findAsrModel(providers: StoredProvider[]): VisionChoice | null {
  for (const pattern of ASR_PATTERNS) {
    for (const provider of providers) {
      const model = provider.models.find(item => pattern.test(item.id) && identifyModel(provider.baseUrl, item).uses.includes("audio"));
      if (model) return { provider, model: model.id };
    }
  }
  return null;
}

async function loadProvidersWithKeys(): Promise<StoredProvider[]> {
  const metas = listProviderMetas();
  const providers = await Promise.all(
    metas.map((meta) => getStoredProvider(meta.id)),
  );
  return providers.filter(
    (provider): provider is StoredProvider =>
      Boolean(provider && provider.apiKey.trim()),
  );
}

function parseVisionText(body: unknown, style: ApiStyle): string {
  const text = extractFullText(body, style).trim();
  if (!text) {
    const upstreamError = extractUpstreamError(body);
    if (upstreamError) throw new Error(upstreamError);
    const record =
      body && typeof body === "object" ? (body as Record<string, unknown>) : {};
    const error = record.error;
    if (
      error &&
      typeof error === "object" &&
      typeof (error as Record<string, unknown>).message === "string"
    ) {
      throw new Error((error as Record<string, unknown>).message as string);
    }
    throw new Error("视觉模型没有返回描述。");
  }
  return text.slice(0, 10000);
}

async function describeImages(
  choice: VisionChoice,
  images: UpstreamImage[],
  instruction: string,
  signal?: AbortSignal,
): Promise<string> {
  const requestId = newRequestId("vision");
  const onAbort = () => {
    void LumeHttp.cancel({ requestId }).catch(() => undefined);
  };
  signal?.addEventListener("abort", onAbort, { once: true });
  const headers: Record<string, string> = {
    ...providerAuthHeaders(choice.provider.apiKey, choice.provider.apiStyle),
    "Content-Type": "application/json",
    Accept: "application/json",
    "User-Agent": "lume-chat/1.0",
  };
  const requestBody = buildUpstreamBody(
    choice.provider.apiStyle,
    choice.model,
    [{ role: "user", content: instruction, images }],
    "",
    0.2,
    1400,
  );
  requestBody.stream = false;
  const baseUrl = choice.provider.baseUrl.replace(/\/+$/, "");
  let result: NativeJsonResult;
  try {
    result = await LumeHttp.postJson({
      url: upstreamEndpoint(baseUrl, choice.provider.apiStyle),
      headers,
      body: JSON.stringify(requestBody),
      requestId,
      timeoutMs: 120000,
    });
  } catch {
    if (signal?.aborted) throw new Error("图片分析已取消。");
    throw new Error("视觉模型连接失败。");
  } finally {
    signal?.removeEventListener("abort", onAbort);
  }
  if (signal?.aborted || result.cancelled) throw new Error("图片分析已取消。");
  if (!result.ok) throw new Error(`视觉模型拒绝了请求（${result.status}）。`);
  let responseBody: unknown;
  try {
    responseBody = JSON.parse(result.body ?? "");
  } catch {
    throw new Error("视觉模型返回了无法识别的内容。");
  }
  return parseVisionText(responseBody, choice.provider.apiStyle);
}

async function describeImagesWithFallback(
  choices: VisionChoice[],
  images: UpstreamImage[],
  instruction: string,
  signal?: AbortSignal,
): Promise<string> {
  if (!choices.length) throw new Error("没有找到可用的视觉模型。");
  let lastError = "没有找到可用的视觉模型。";
  for (const choice of choices) {
    if (signal?.aborted) throw new Error("图片分析已取消。");
    try {
      return await describeImages(choice, images, instruction, signal);
    } catch (error) {
      if (signal?.aborted) throw error;
      lastError = errorDetail(error);
    }
  }
  throw new Error(lastError);
}

async function transcribeWav(
  wavBase64: string,
  providers: StoredProvider[],
  signal?: AbortSignal,
): Promise<string> {
  const choice = findAsrModel(providers);
  if (!choice) {
    throw new Error("没有找到已配置的语音转写模型（例如 SenseVoiceSmall）。");
  }
  const requestId = newRequestId("asr");
  const onAbort = () => {
    void LumeHttp.cancel({ requestId }).catch(() => undefined);
  };
  signal?.addEventListener("abort", onAbort, { once: true });
  let result: NativeJsonResult;
  try {
    result = await LumeHttp.postMultipart({
      url: `${choice.provider.baseUrl}/audio/transcriptions`,
      headers: {
        ...providerAuthHeaders(choice.provider.apiKey, choice.provider.apiStyle),
        Accept: "application/json",
      },
      fields: { model: choice.model },
      fileBase64: wavBase64,
      fileName: "audio.wav",
      fileMime: "audio/wav",
      requestId,
      timeoutMs: 180000,
    });
  } catch {
    if (signal?.aborted) throw new Error("请求已取消。");
    throw new Error("语音转写服务连接失败。");
  } finally {
    signal?.removeEventListener("abort", onAbort);
  }
  if (signal?.aborted || result.cancelled) throw new Error("请求已取消。");
  if (!result.ok) throw new Error(`语音转写失败（${result.status}）。`);
  let data: { text?: unknown };
  try {
    data = JSON.parse(result.body ?? "") as { text?: unknown };
  } catch {
    throw new Error("语音转写没有返回文字。");
  }
  const text = typeof data.text === "string" ? data.text.trim() : "";
  if (!text) throw new Error("语音转写没有返回文字。");
  return text;
}

function decodeXml(value: string): string {
  return value
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) =>
      String.fromCodePoint(parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_, dec: string) =>
      String.fromCodePoint(parseInt(dec, 10)),
    )
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function cleanText(text: string): string {
  return text
    .replace(/\u0000/g, "")
    .replace(/\r\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, MAX_TEXT_PER_ATTACHMENT + 2000);
}

async function extractDocument(
  extension: string,
  bytes: Uint8Array,
): Promise<CachedText | null> {
  if (extension in TEXT_EXTENSIONS) {
    const text = new TextDecoder("utf-8").decode(bytes).replace(/^\ufeff/, "");
    return { label: TEXT_EXTENSIONS[extension], text: cleanText(text) };
  }
  if (extension === "docx") {
    const arrayBuffer = bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength,
    ) as ArrayBuffer;
    const result = await mammoth.extractRawText({ arrayBuffer });
    return { label: "Word 文本", text: cleanText(result.value) };
  }
  if (extension === "xlsx") {
    const workbook = XLSX.read(bytes, { type: "array" });
    const parts: string[] = [];
    for (const name of workbook.SheetNames) {
      const sheet = workbook.Sheets[name];
      if (!sheet) continue;
      const csv = XLSX.utils.sheet_to_csv(sheet, { blankrows: false });
      if (csv.trim()) parts.push(`【工作表：${name}】\n${csv}`);
    }
    return { label: "表格内容", text: cleanText(parts.join("\n\n")) };
  }
  if (extension === "pptx") {
    const zip = await JSZip.loadAsync(bytes);
    const slideNames = Object.keys(zip.files)
      .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
      .sort((a, b) => {
        const na = Number(a.match(/slide(\d+)\.xml$/)?.[1] ?? 0);
        const nb = Number(b.match(/slide(\d+)\.xml$/)?.[1] ?? 0);
        return na - nb;
      });
    const parts: string[] = [];
    for (let index = 0; index < slideNames.length; index += 1) {
      const xml = await zip.file(slideNames[index])?.async("string");
      if (!xml) continue;
      const texts: string[] = [];
      const re = /<a:t>([\s\S]*?)<\/a:t>/g;
      let match: RegExpExecArray | null;
      while ((match = re.exec(xml))) {
        const value = decodeXml(match[1]).trim();
        if (value) texts.push(value);
      }
      if (texts.length) parts.push(`【第 ${index + 1} 页】\n${texts.join(" ")}`);
    }
    return { label: "演示文稿文本", text: cleanText(parts.join("\n\n")) };
  }
  if (extension === "pdf") {
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
    const task = pdfjs.getDocument({
      data: bytes,
      disableFontFace: true,
      isEvalSupported: false,
      useSystemFonts: true,
    });
    const document = await task.promise;
    try {
      const pages: string[] = [];
      for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
        const page = await document.getPage(pageNumber);
        const content = await page.getTextContent();
        const items = content.items as Array<{
          str?: string;
          hasEOL?: boolean;
        }>;
        const lines: string[] = [];
        let line = "";
        for (const item of items) {
          if (typeof item.str === "string") {
            line += item.str;
            if (item.hasEOL) {
              lines.push(line);
              line = "";
            }
          }
        }
        if (line.trim()) lines.push(line);
        pages.push(lines.join("\n"));
      }
      return { label: "PDF 文本", text: cleanText(pages.join("\n\n")) };
    } finally {
      await document.destroy();
    }
  }
  return null;
}

export interface AttachmentEnrichmentOptions {
  providerId?: string;
  model?: string;
  /** Explicit vision capability of the current model; overrides heuristics. */
  vision?: boolean;
  signal?: AbortSignal;
}

/**
 * Client-side attachment processing. Reads user attachments on
 * device, extracts document text, asks vision/ASR models when needed, and
 * appends the resulting notes to each message before sending upstream.
 */
export async function enrichChatMessages(
  messages: ApiChatMessage[],
  options: AttachmentEnrichmentOptions = {},
): Promise<UpstreamMessage[]> {
  const enriched: UpstreamMessage[] = messages.map((message) => ({
    role: message.role,
    content: message.content,
    ...(message.toolCalls?.length ? { toolCalls: message.toolCalls } : {}),
    ...(message.anthropicThinking?.length ? { anthropicThinking: message.anthropicThinking } : {}),
    ...(message.responsesReasoning?.length ? { responsesReasoning: message.responsesReasoning } : {}),
    ...(message.deepseekReasoning !== undefined ? { deepseekReasoning: message.deepseekReasoning } : {}),
    ...(message.toolCallId ? { toolCallId: message.toolCallId } : {}),
    ...(message.name ? { name: message.name } : {}),
  }));
  if (!messages.some((m) => m.role === "user" && m.attachments?.length)) {
    return enriched;
  }
  const providers = await loadProvidersWithKeys();
  const notes: string[][] = messages.map(() => []);
  let textBudget = MAX_TEXT_BUDGET;
  let imageBudget = MAX_IMAGES;
  const currentModel = options.providerId && options.model
    ? providers
        .find((provider) => provider.id === options.providerId)
        ?.models.find((model) => model.id === options.model)
    : undefined;
  const currentVision = Boolean(
    options.model &&
      (options.vision ??
        modelSupportsVision(
          options.model,
          currentModel?.label,
          currentModel ? chatCapabilities(currentModel) : undefined,
        )),
  );
  const visionChoices = findVisionChoices(
    providers,
    options.providerId,
    options.model,
    { excludeCurrent: !currentVision },
  );
  const signal = options.signal;

  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (!message.attachments?.length || message.role !== "user") continue;
    const references = message.attachments.slice(0, MAX_ATTACHMENTS_PER_MESSAGE);
    for (const reference of references) {
      if (signal?.aborted) throw new Error("请求已取消。");
      const name = displayName(reference.name, reference.id);
      const extension = attachmentExtension(reference.id, reference.name);
      const kind = attachmentKind(extension);
      if (!reference.id.startsWith("up-")) {
        notes[index].push(`- 附件《${name}》已失效，无法读取。`);
        continue;
      }
      try {
        if (kind === "image") {
          if (imageBudget <= 0) {
            notes[index].push(`- 图片附件《${name}》因上下文限制未发送。`);
            continue;
          }
          if (!currentVision && textBudget <= 0) {
            notes[index].push(
              `- 图片附件《${name}》因上下文长度限制未展开。`,
            );
            continue;
          }
          let bytes: AttachmentBytes;
          try {
            bytes = await loadAttachment(reference.id);
          } catch (error) {
            if (errorDetail(error) === "附件已失效，无法读取。") {
              notes[index].push(`- 附件《${name}》已失效，无法读取。`);
              continue;
            }
            throw error;
          }
          if (bytes.bytes > MAX_IMAGE_BYTES) {
            notes[index].push(
              `- 图片附件《${name}》超过 15 MB，未发送给模型。`,
            );
            continue;
          }
          if (currentVision) {
            imageBudget -= 1;
            const target = enriched[index];
            target.images = [
              ...(target.images ?? []),
              { mime: bytes.mime, base64: bytes.base64 },
            ];
            notes[index].push(`- 图片附件《${name}》已随消息附上。`);
            continue;
          }
          let description = entryFor(reference.id).vision ?? "";
          if (!description) {
            if (!visionChoices.length) {
              notes[index].push(
                `- 图片附件《${name}》已读取，但当前对话模型不支持看图，且没有找到可用的视觉模型；图片文件本身正常，请在「模型与服务商」中切换支持视觉的模型或配置视觉辅助模型。`,
              );
              continue;
            }
            try {
              description = (
                await describeImagesWithFallback(
                  visionChoices,
                  [{ mime: bytes.mime, base64: bytes.base64 }],
                  IMAGE_DESCRIPTION_INSTRUCTION,
                  signal,
                )
              ).slice(0, MAX_VISION_TEXT);
            } catch (error) {
              if (signal?.aborted) throw error;
              notes[index].push(
                `- 图片附件《${name}》已读取，但当前模型不支持直接看图，视觉辅助模型解析也失败（${clipText(errorDetail(error), 240, 240)}）。图片文件本身正常；请切换支持视觉的模型，或在「模型与服务商」中为当前模型开启视觉支持。`,
              );
              continue;
            }
            entryFor(reference.id).vision = description;
            writeCache();
          }
          const clip = clipText(description, MAX_TEXT_PER_ATTACHMENT, textBudget);
          if (!clip) {
            notes[index].push(
              `- 图片附件《${name}》因上下文长度限制未展开。`,
            );
            continue;
          }
          textBudget -= clip.length;
          notes[index].push(
            `- 图片附件《${name}》（图片内容描述，由视觉模型分析）：\n${clip}`,
          );
          continue;
        }

        if (kind === "audio" || kind === "video") {
          if (textBudget <= 0) {
            notes[index].push(`- 附件《${name}》因上下文长度限制未展开。`);
            continue;
          }
          try {
            let transcript = entryFor(reference.id).transcript ?? "";
            if (!transcript) {
              const wav = await LumeFiles.extractAudioWav({
                id: reference.id,
                maxSeconds: MAX_VIDEO_SECONDS,
              });
              transcript = await transcribeWav(wav.base64, providers, signal);
              entryFor(reference.id).transcript = transcript;
              writeCache();
            }
            const prefix = `（音频最长转写前 ${Math.round(MAX_VIDEO_SECONDS / 60)} 分钟）\n`;
            const clip = clipText(
              `${prefix}${transcript}`,
              MAX_TEXT_PER_ATTACHMENT,
              textBudget,
            );
            if (!clip) {
              notes[index].push(
                `- 附件《${name}》的${kind === "video" ? "视频音轨" : "音频"}因上下文长度限制未展开。`,
              );
              continue;
            }
            textBudget -= clip.length;
            notes[index].push(
              `- 附件《${name}》（${kind === "video" ? "视频音轨转写" : "音频转写"}）：\n${clip}`,
            );
          } catch (error) {
            const label = kind === "video" ? "视频音轨转写失败" : "音频转写失败";
            notes[index].push(`- 附件《${name}》的${label}：${errorDetail(error)}`);
          }
          if (kind === "audio") continue;
        }

        if (kind === "video") {
          if (!visionChoices.length) {
            notes[index].push(`- 附件《${name}》的视频画面未解析：没有可用的视觉模型。`);
            continue;
          }
          if (textBudget <= 0) {
            notes[index].push(
              `- 附件《${name}》的视频画面因上下文长度限制未展开。`,
            );
            continue;
          }
          try {
            let description = entryFor(reference.id).vision ?? "";
            if (!description) {
              const frames = await LumeFiles.extractVideoFrames({
                id: reference.id,
                maxFrames: MAX_VIDEO_FRAMES,
              });
              const usable = frames.frames
                .filter((frame) => frame.base64)
                .slice(0, MAX_VIDEO_FRAMES);
              if (!usable.length) {
                notes[index].push(`- 附件《${name}》视频画面未解析：未能抽取画面帧。`);
                continue;
              }
              const timestamps = usable
                .map((frame) => `约 ${(frame.timestampMs / 1000).toFixed(1)} 秒`)
                .join("、");
              description = (
                await describeImagesWithFallback(
                  visionChoices,
                  usable.map((frame) => ({
                    mime: frame.mime || "image/jpeg",
                    base64: frame.base64,
                  })),
                  `以下是从用户上传的视频中按时间顺序抽取的画面帧（时间点：${timestamps}）。请按时间顺序描述主体、场景、动作变化、镜头变化和清晰可辨的文字，最后给出视频整体内容概括。看不清的内容请标注为不确定，不要编造。`,
                  signal,
                )
              ).slice(0, MAX_VISION_TEXT);
              entryFor(reference.id).vision = description;
              writeCache();
            }
            const clip = clipText(description, MAX_TEXT_PER_ATTACHMENT, textBudget);
            if (!clip) {
              notes[index].push(
                `- 附件《${name}》的视频画面因上下文长度限制未展开。`,
              );
              continue;
            }
            textBudget -= clip.length;
            notes[index].push(
              `- 附件《${name}》（视频画面描述，由视觉模型分析）：\n${clip}`,
            );
          } catch (error) {
            notes[index].push(`- 附件《${name}》视频画面未解析：${errorDetail(error)}`);
          }
          continue;
        }

        if (kind === "document") {
          if (textBudget <= 0) {
            notes[index].push(`- 附件《${name}》因上下文长度限制未展开。`);
            continue;
          }
          try {
            let result = entryFor(reference.id).text;
            if (!result) {
              const bytes = bytesFromBase64((await loadAttachment(reference.id)).base64);
              const extracted = await extractDocument(extension, bytes);
              if (!extracted) {
                notes[index].push(`- 附件《${name}》暂不支持读取内容。`);
                continue;
              }
              result = { label: extracted.label, text: extracted.text };
              entryFor(reference.id).text = result;
              writeCache();
            }
            if (!result.text.trim()) {
              notes[index].push(`- 附件《${name}》没有可读取的文字内容。`);
              continue;
            }
            const clip = clipText(result.text, MAX_TEXT_PER_ATTACHMENT, textBudget);
            if (!clip) {
              notes[index].push(`- 附件《${name}》因上下文长度限制未展开。`);
              continue;
            }
            textBudget -= clip.length;
            notes[index].push(`- 附件《${name}》（${result.label}）：\n${clip}`);
          } catch (error) {
            if (errorDetail(error) === "附件已失效，无法读取。") {
              notes[index].push(`- 附件《${name}》已失效，无法读取。`);
            } else {
              notes[index].push(`- 附件《${name}》处理失败：${errorDetail(error)}`);
            }
          }
          continue;
        }

        notes[index].push(`- 附件《${name}》暂不支持读取内容。`);
      } catch (error) {
        notes[index].push(`- 附件《${name}》处理失败：${errorDetail(error)}`);
      }
    }
  }

  for (let index = 0; index < enriched.length; index += 1) {
    if (!notes[index].length) continue;
    enriched[index].content = `${enriched[index].content}\n\n[用户上传的附件]\n${notes[index].join("\n")}`;
  }
  return enriched;
}
