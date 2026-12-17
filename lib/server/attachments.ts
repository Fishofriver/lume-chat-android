import "server-only";

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import JSZip from "jszip";
import mammoth from "mammoth";
import * as XLSX from "xlsx";

import { fileInfo } from "@/lib/server/files";
import { listProviderConfigs, type ProviderModel, type StoredProvider } from "@/lib/server/providers";
import { providerAuthHeaders } from "@/lib/server/upstream";
import {
  describeImages,
  findVisionChoice,
  isVisionModelId,
  type VisionChoice,
} from "@/lib/server/vision";

const DATA_DIR = process.env.LUME_DATA_DIR
  ? path.resolve(process.env.LUME_DATA_DIR)
  : path.join(process.cwd(), "data");
const CACHE_DIR = path.join(DATA_DIR, "attachment-cache");

const MAX_ATTACHMENTS_PER_MESSAGE = 8;
const MAX_IMAGES = 6;
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_TEXT_BUDGET = 30000;
const MAX_TEXT_PER_ATTACHMENT = 12000;
const MAX_VIDEO_SECONDS = 300;
const MAX_VIDEO_FRAMES = 4;
const MAX_VISION_TEXT = 6000;

const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "webp", "gif"]);
const AUDIO_EXTENSIONS = new Set(["mp3", "m4a", "wav", "ogg"]);
const VIDEO_EXTENSIONS = new Set(["mp4", "webm", "mov"]);
const DOCUMENT_EXTENSIONS = new Set(["pdf", "docx", "xlsx", "pptx", "txt", "md", "markdown", "csv", "json"]);

export interface AttachmentReference {
  id: string;
  name: string;
}

export interface IncomingChatMessage {
  role: "user" | "assistant";
  content: string;
  attachments?: AttachmentReference[];
}

export interface UpstreamImage {
  mime: string;
  base64: string;
}

export interface EnrichedChatMessage {
  role: "user" | "assistant";
  content: string;
  images?: UpstreamImage[];
}

type AttachmentKind = "image" | "audio" | "video" | "document" | "other";

interface ExtractionCache {
  kind: "document" | "audio" | "video";
  text: string;
}

function ensureCacheDir(): void {
  fs.mkdirSync(CACHE_DIR, { recursive: true, mode: 0o700 });
  try {
    fs.chmodSync(CACHE_DIR, 0o700);
  } catch {
    /* Best-effort. */
  }
}

function cachePath(fileId: string): string | null {
  if (!/^(up|out)-[0-9a-f-]{36}\.[a-z0-9]+$/i.test(fileId)) return null;
  return path.join(CACHE_DIR, `${fileId}.json`);
}

function readCache(fileId: string): string | null {
  const target = cachePath(fileId);
  if (!target) return null;
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(target, "utf8"));
    if (parsed && typeof parsed === "object" && typeof (parsed as { text?: unknown }).text === "string") {
      return (parsed as { text: string }).text;
    }
  } catch {
    /* Ignore a missing or corrupt cache. */
  }
  return null;
}

function writeCache(fileId: string, kind: ExtractionCache["kind"], text: string): void {
  const target = cachePath(fileId);
  if (!target) return;
  try {
    ensureCacheDir();
    fs.writeFileSync(target, JSON.stringify({ kind, text }), { mode: 0o600 });
    try {
      fs.chmodSync(target, 0o600);
    } catch {
      /* Best-effort. */
    }
  } catch {
    /* A cache failure should never fail the user's request. */
  }
}

function visionCachePath(fileId: string): string | null {
  if (!/^(up|out)-[0-9a-f-]{36}\.[a-z0-9]+$/i.test(fileId)) return null;
  return path.join(CACHE_DIR, `${fileId}.vision.json`);
}

function readVisionCache(fileId: string): string | null {
  const target = visionCachePath(fileId);
  if (!target) return null;
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(target, "utf8"));
    if (parsed && typeof parsed === "object" && typeof (parsed as { text?: unknown }).text === "string") {
      return (parsed as { text: string }).text;
    }
  } catch {
    /* Ignore a missing or corrupt cache. */
  }
  return null;
}

function writeVisionCache(fileId: string, text: string): void {
  const target = visionCachePath(fileId);
  if (!target) return;
  try {
    ensureCacheDir();
    fs.writeFileSync(target, JSON.stringify({ text }), { mode: 0o600 });
    try {
      fs.chmodSync(target, 0o600);
    } catch {
      /* Best-effort. */
    }
  } catch {
    /* A cache failure should never fail the user's request. */
  }
}

function attachmentKind(extension: string): AttachmentKind {
  if (IMAGE_EXTENSIONS.has(extension)) return "image";
  if (AUDIO_EXTENSIONS.has(extension)) return "audio";
  if (VIDEO_EXTENSIONS.has(extension)) return "video";
  if (DOCUMENT_EXTENSIONS.has(extension)) return "document";
  return "other";
}

function cleanExtractedText(value: string): string {
  return value
    .replace(/\u0000/g, "")
    .replace(/\r\n?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function decodeXml(value: string): string {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

async function extractPptxText(buffer: Buffer): Promise<string> {
  const zip = await JSZip.loadAsync(buffer);
  const slides = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .sort((a, b) => {
      const aNumber = Number(a.match(/slide(\d+)\.xml$/)?.[1] || "0");
      const bNumber = Number(b.match(/slide(\d+)\.xml$/)?.[1] || "0");
      return aNumber - bNumber;
    });
  const parts: string[] = [];
  for (let index = 0; index < slides.length; index += 1) {
    const xml = await zip.files[slides[index]].async("string");
    const texts = Array.from(xml.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g))
      .map((match) => decodeXml(match[1]))
      .filter((value) => value.trim());
    if (texts.length > 0) {
      parts.push(`【第 ${index + 1} 页】\n${texts.join("\n")}`);
    }
  }
  return parts.join("\n\n");
}

function runPythonPdf(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const script = `import sys, json\ntry:\n    import fitz\n    doc = fitz.open(sys.argv[1])\n    parts = []\n    for i in range(min(doc.page_count, 200)):\n        parts.append(doc[i].get_text("text"))\n    print(json.dumps({"text": "\\n".join(parts)}))\nexcept Exception as exc:\n    print(json.dumps({"error": str(exc)}))\n`;
    const child = spawn("python3", ["-W", "ignore", "-c", script, filePath], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve(stdout);
    };
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      finish(new Error("PDF 读取超时。"));
    }, 60000);
    child.stdout?.on("data", (chunk: Buffer) => {
      if (stdout.length < 8 * 1024 * 1024) stdout += chunk.toString("utf8");
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      if (stderr.length < 4000) stderr += chunk.toString("utf8");
    });
    child.on("error", () => finish(new Error("PDF 读取环境不可用。")));
    child.on("close", (code) => {
      if (code === 0) finish();
      else finish(new Error("PDF 读取失败。"));
    });
  });
}

async function extractPdfText(filePath: string): Promise<string> {
  const raw = await runPythonPdf(filePath);
  let parsed: { text?: unknown; error?: unknown };
  try {
    parsed = JSON.parse(raw.trim()) as { text?: unknown; error?: unknown };
  } catch {
    throw new Error("PDF 读取结果无法解析。");
  }
  if (typeof parsed.error === "string") throw new Error("PDF 读取失败。");
  return typeof parsed.text === "string" ? parsed.text : "";
}

async function extractDocumentText(filePath: string, extension: string): Promise<string> {
  if (["txt", "md", "markdown", "csv", "json"].includes(extension)) {
    return cleanExtractedText(fs.readFileSync(filePath, "utf8"));
  }
  if (extension === "docx") {
    const result = await mammoth.extractRawText({ buffer: fs.readFileSync(filePath) });
    return cleanExtractedText(result.value);
  }
  if (extension === "pdf") {
    return cleanExtractedText(await extractPdfText(filePath));
  }
  if (extension === "xlsx") {
    const workbook = XLSX.read(fs.readFileSync(filePath), { type: "buffer" });
    const parts: string[] = [];
    for (const name of workbook.SheetNames) {
      const csv = XLSX.utils.sheet_to_csv(workbook.Sheets[name], { blankrows: false });
      if (csv.trim()) parts.push(`【工作表：${name}】\n${cleanExtractedText(csv)}`);
    }
    return parts.join("\n\n");
  }
  if (extension === "pptx") {
    return cleanExtractedText(await extractPptxText(fs.readFileSync(filePath)));
  }
  return "";
}

function runProcess(command: string, args: string[], timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve();
    };
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      finish(new Error("音视频转换超时。"));
    }, timeoutMs);
    child.stderr?.on("data", (chunk: Buffer) => {
      if (stderr.length < 8000) stderr += chunk.toString("utf8");
    });
    child.on("error", (error) => finish(error));
    child.on("close", (code) => {
      if (code === 0) finish();
      else finish(new Error("音频提取失败。"));
    });
  });
}

function findAsrModel(): { provider: StoredProvider; model: ProviderModel } | null {
  const providers = listProviderConfigs().filter((provider) => provider.apiKey.trim());
  const patterns = [
    /FunAudioLLM\/SenseVoiceSmall/i,
    /Qwen3-ASR/i,
    /XingChenASR/i,
    /SenseVoice/i,
    /whisper/i,
    /(^|\/)ASR/i,
  ];
  for (const pattern of patterns) {
    for (const provider of providers) {
      const model = provider.models.find((item) => pattern.test(item.id));
      if (model) return { provider, model };
    }
  }
  return null;
}

async function transcribeWav(wav: Buffer): Promise<string> {
  const choice = findAsrModel();
  if (!choice) throw new Error("没有找到已配置的语音转写模型（例如 SenseVoiceSmall）。");
  const form = new FormData();
  form.append("model", choice.model.id);
  form.append("file", new Blob([new Uint8Array(wav)], { type: "audio/wav" }), "audio.wav");
  let response: Response;
  try {
    response = await fetch(`${choice.provider.baseUrl}/audio/transcriptions`, {
      method: "POST",
      headers: providerAuthHeaders(choice.provider.apiKey, choice.provider.apiStyle),
      body: form,
      signal: AbortSignal.timeout(180000),
    });
  } catch {
    throw new Error("语音转写服务连接失败。");
  }
  if (!response.ok) {
    throw new Error(`语音转写失败（${response.status}）。`);
  }
  const data = (await response.json()) as { text?: unknown };
  const text = typeof data.text === "string" ? data.text.trim() : "";
  if (!text) throw new Error("语音转写没有返回文字。");
  return text;
}

async function extractAudioText(filePath: string): Promise<string> {
  const tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "lume-audio-"));
  const output = path.join(tempDir, "audio.wav");
  try {
    await runProcess(
      "ffmpeg",
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-i",
        filePath,
        "-t",
        String(MAX_VIDEO_SECONDS),
        "-vn",
        "-ac",
        "1",
        "-ar",
        "16000",
        "-acodec",
        "pcm_s16le",
        output,
      ],
      180000,
    );
    const wav = await fs.promises.readFile(output);
    const text = await transcribeWav(wav);
    const limitNote = `（音频最长转写前 ${Math.round(MAX_VIDEO_SECONDS / 60)} 分钟）`;
    return `${limitNote}\n${text}`;
  } finally {
    await fs.promises.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

function attachmentDisplayName(name: string | undefined, fallback: string): string {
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
  return `${text.slice(0, Math.max(0, max - 20))}\n（内容过长，已截断）`;
}

async function attachmentText(
  fileId: string,
  filePath: string,
  extension: string,
  kind: "document" | "audio" | "video",
): Promise<{ text: string; label: string }> {
  const cached = readCache(fileId);
  let text = cached;
  let label =
    kind === "document"
      ? "文档内容"
      : kind === "audio"
        ? "语音转写"
        : "视频音轨转写";
  if (text === null) {
    if (kind === "document") {
      text = await extractDocumentText(filePath, extension);
    } else {
      const transcript = await extractAudioText(filePath);
      text = transcript;
    }
    text = cleanExtractedText(text);
    writeCache(fileId, kind, text);
  }
  return { text, label };
}

function probeVideoDuration(filePath: string): Promise<number | null> {
  return new Promise((resolve) => {
    const child = spawn(
      "ffprobe",
      [
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "default=nw=1:nk=1",
        filePath,
      ],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    let stdout = "";
    let settled = false;
    const finish = (value: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(value);
    };
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      finish(null);
    }, 15_000);
    child.stdout?.on("data", (chunk: Buffer) => {
      if (stdout.length < 1000) stdout += chunk.toString("utf8");
    });
    child.on("error", () => finish(null));
    child.on("close", (code) => {
      if (code !== 0) {
        finish(null);
        return;
      }
      const value = Number(stdout.trim());
      finish(Number.isFinite(value) && value > 0 ? value : null);
    });
  });
}

async function extractVideoFrames(
  filePath: string,
): Promise<{ images: UpstreamImage[]; timestamps: number[] }> {
  const duration = await probeVideoDuration(filePath);
  let timestamps: number[];
  if (duration === null) {
    timestamps = [0, 1, 2, 3];
  } else if (duration <= 0.2) {
    timestamps = [0];
  } else {
    const end = Math.max(0.05, duration - 0.15);
    const raw = [0, duration * 0.33, duration * 0.66, end];
    timestamps = Array.from(
      new Set(raw.map((value) => Math.round(Math.min(value, duration) * 10) / 10)),
    )
      .sort((a, b) => a - b)
      .slice(0, MAX_VIDEO_FRAMES);
  }
  const tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "lume-frames-"));
  const images: UpstreamImage[] = [];
  const used: number[] = [];
  try {
    for (let index = 0; index < timestamps.length; index += 1) {
      const output = path.join(tempDir, `frame-${index}.jpg`);
      try {
        await runProcess(
          "ffmpeg",
          [
            "-hide_banner",
            "-loglevel",
            "error",
            "-y",
            "-ss",
            String(timestamps[index]),
            "-i",
            filePath,
            "-frames:v",
            "1",
            "-vf",
            "scale=768:-2:force_original_aspect_ratio=decrease",
            "-q:v",
            "4",
            output,
          ],
          60_000,
        );
        if (!fs.existsSync(output)) continue;
        const bytes = fs.readFileSync(output);
        if (bytes.length === 0) continue;
        images.push({ mime: "image/jpeg", base64: bytes.toString("base64") });
        used.push(timestamps[index]);
      } catch {
        /* Skip a frame that could not be extracted. */
      }
    }
  } finally {
    await fs.promises.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
  }
  return { images, timestamps: used };
}

async function imageDescription(
  fileId: string,
  mime: string,
  base64: string,
  choice: VisionChoice,
  signal?: AbortSignal,
): Promise<string> {
  const cached = readVisionCache(fileId);
  if (cached) return cached;
  const text = await describeImages(
    choice,
    [{ mime, base64 }],
    "请分析这张用户上传的附件图片。客观描述画面主体、场景、动作、颜色和构图；逐字列出图中清晰可辨的文字。看不清的内容请标注为不确定，不要编造。",
    signal,
  );
  const clipped = text.slice(0, MAX_VISION_TEXT);
  writeVisionCache(fileId, clipped);
  return clipped;
}

async function videoDescription(
  fileId: string,
  filePath: string,
  choice: VisionChoice,
  signal?: AbortSignal,
): Promise<string> {
  const cached = readVisionCache(fileId);
  if (cached) return cached;
  const frames = await extractVideoFrames(filePath);
  if (frames.images.length === 0) throw new Error("没有可用的视频画面。");
  const timestamps = frames.timestamps.map((value) => `约 ${value.toFixed(1)} 秒`).join("、");
  const text = await describeImages(
    choice,
    frames.images,
    `以下是从用户上传的视频中按时间顺序抽取的画面帧（时间点：${timestamps}）。请按时间顺序描述主体、场景、动作变化、镜头变化和清晰可辨的文字，最后给出视频整体内容概括。看不清的内容请标注为不确定，不要编造。`,
    signal,
  );
  const clipped = text.slice(0, MAX_VISION_TEXT);
  writeVisionCache(fileId, clipped);
  return clipped;
}

export interface AttachmentEnrichmentOptions {
  providerId?: string;
  model?: string;
  signal?: AbortSignal;
}

export async function enrichChatMessages(
  messages: IncomingChatMessage[],
  options: AttachmentEnrichmentOptions = {},
): Promise<EnrichedChatMessage[]> {
  const enriched: EnrichedChatMessage[] = messages.map((message) => ({
    role: message.role,
    content: message.content,
  }));
  const sections: string[][] = messages.map(() => []);
  let textBudget = MAX_TEXT_BUDGET;
  let imageBudget = MAX_IMAGES;
  const currentVision = options.model ? isVisionModelId(options.model) : false;
  const visionChoice = findVisionChoice(options.providerId, options.model);

  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (!message.attachments?.length || message.role !== "user") continue;
    const references = message.attachments.slice(0, MAX_ATTACHMENTS_PER_MESSAGE);
    for (const reference of references) {
      const info = fileInfo(reference.id);
      const displayName = attachmentDisplayName(reference.name, reference.id);
      if (!info || !reference.id.startsWith("up-")) {
        sections[index].push(`- 附件《${displayName}》已失效，无法读取。`);
        continue;
      }
      const extension = info.extension;
      const kind = attachmentKind(extension);
      if (kind === "image") {
        if (imageBudget <= 0) {
          sections[index].push(`- 图片附件《${displayName}》因上下文限制未发送。`);
          continue;
        }
        if (!currentVision && textBudget <= 0) {
          sections[index].push(`- 图片附件《${displayName}》因上下文长度限制未展开。`);
          continue;
        }
        try {
          const bytes = fs.readFileSync(info.path);
          if (bytes.length > MAX_IMAGE_BYTES) {
            sections[index].push(`- 图片附件《${displayName}》超过 15 MB，未发送给模型。`);
            continue;
          }
          const mime = info.mime.split(";")[0];
          const base64 = bytes.toString("base64");
          if (currentVision) {
            if (!enriched[index].images) enriched[index].images = [];
            enriched[index].images!.push({ mime, base64 });
            imageBudget -= 1;
            sections[index].push(`- 图片附件《${displayName}》已随消息附上。`);
            continue;
          }
          if (!visionChoice) {
            sections[index].push(
              `- 图片附件《${displayName}》未解析：当前对话模型可能不支持图片，且没有找到可用的视觉模型。`,
            );
            continue;
          }
          const description = await imageDescription(
            reference.id,
            mime,
            base64,
            visionChoice,
            options.signal,
          );
          const clip = clipText(description, MAX_TEXT_PER_ATTACHMENT, textBudget);
          if (!clip) {
            sections[index].push(`- 图片附件《${displayName}》因上下文长度限制未展开。`);
            continue;
          }
          textBudget -= clip.length;
          imageBudget -= 1;
          sections[index].push(`- 图片附件《${displayName}》（图片内容描述，由视觉模型分析）：\n${clip}`);
        } catch (error) {
          const detail = error instanceof Error ? error.message : "处理失败";
          sections[index].push(`- 图片附件《${displayName}》未能解析：${detail}`);
        }
        continue;
      }
      if (kind !== "document" && kind !== "audio" && kind !== "video") {
        sections[index].push(`- 附件《${displayName}》暂不支持读取内容。`);
        continue;
      }

      if (kind === "video") {
        if (textBudget > 0) {
          try {
            const result = await attachmentText(reference.id, info.path, extension, kind);
            const clip = clipText(result.text, MAX_TEXT_PER_ATTACHMENT, textBudget);
            if (clip) {
              textBudget -= clip.length;
              sections[index].push(`- 附件《${displayName}》（${result.label}）：\n${clip}`);
            } else {
              sections[index].push(`- 附件《${displayName}》的音轨因上下文长度限制未展开。`);
            }
          } catch (error) {
            const detail = error instanceof Error ? error.message : "处理失败";
            sections[index].push(`- 附件《${displayName}》视频音轨转写失败：${detail}`);
          }
        } else {
          sections[index].push(`- 附件《${displayName}》的视频音轨因上下文长度限制未展开。`);
        }

        if (!visionChoice) {
          sections[index].push(`- 附件《${displayName}》视频画面未解析：没有可用的视觉模型。`);
          continue;
        }
        if (textBudget <= 0) {
          sections[index].push(`- 附件《${displayName}》的视频画面因上下文长度限制未展开。`);
          continue;
        }
        try {
          const description = await videoDescription(
            reference.id,
            info.path,
            visionChoice,
            options.signal,
          );
          const clip = clipText(description, MAX_TEXT_PER_ATTACHMENT, textBudget);
          if (!clip) {
            sections[index].push(`- 附件《${displayName}》的视频画面因上下文长度限制未展开。`);
            continue;
          }
          textBudget -= clip.length;
          sections[index].push(
            `- 附件《${displayName}》（视频画面描述，由视觉模型分析）：\n${clip}`,
          );
        } catch (error) {
          const detail = error instanceof Error ? error.message : "处理失败";
          sections[index].push(`- 附件《${displayName}》视频画面未解析：${detail}`);
        }
        continue;
      }

      if (textBudget <= 0) {
        sections[index].push(`- 附件《${displayName}》因上下文长度限制未展开。`);
        continue;
      }
      try {
        const result = await attachmentText(reference.id, info.path, extension, kind);
        if (!result.text) {
          sections[index].push(`- 附件《${displayName}》没有可读取的文字内容。`);
          continue;
        }
        const clip = clipText(result.text, MAX_TEXT_PER_ATTACHMENT, textBudget);
        if (!clip) {
          sections[index].push(`- 附件《${displayName}》因上下文长度限制未展开。`);
          continue;
        }
        textBudget -= clip.length;
        sections[index].push(`- 附件《${displayName}》（${result.label}）：\n${clip}`);
      } catch (error) {
        const detail = error instanceof Error ? error.message : "处理失败";
        sections[index].push(`- 附件《${displayName}》处理失败：${detail}`);
      }
    }
  }

  return enriched.map((message, index) => {
    const notes = sections[index];
    if (notes.length === 0) return message;
    return {
      ...message,
      content: `${message.content}\n\n[用户上传的附件]\n${notes.join("\n")}`,
    };
  });
}
