import { Capacitor } from "@capacitor/core";

import { CLIENT_CONFIG } from "@/lib/client/config";
import { LumeFiles, toMediaFile, type NativeMediaInfo } from "@/lib/client/files";
import { LumeHttp, newRequestId, type NativeJsonResult } from "@/lib/client/http";
import { friendlyHttpError, friendlyNetworkError, MediaError } from "@/lib/client/errors";
import { frameError, resolveMediaRoute } from "@/lib/client/model-routing";
import { openAiVideoSize, parseCompatibleVideoStatus, validVideoTaskId } from "@/lib/client/video-requests";
import { getStoredProvider, recordSuccess, type StoredProvider } from "@/lib/client/providers";
import {
  type MediaKind,
  type MediaModelSpec,
  type MediaProtocol,
} from "@/lib/media-catalog";
import type { MediaFile } from "@/lib/types";
import { hostOf } from "@/lib/media-catalog";
import { officialVideoProtocol } from "@/lib/official-video-catalog";
import {
  buildOfficialVideoRequest, officialVideoHeaders, officialVideoStatusPath, officialVideoTaskId,
  parseOfficialVideoStatus, parsePixVerseJson, pixUploadedImageId, stringifyPixVerseVideo,
} from "@/lib/client/official-video";
import { localVideoImage } from "@/lib/client/video-requests";

const MAX_PROMPT_BYTES = 4096;
const MAX_REF_BYTES = 15 * 1024 * 1024;
const MAX_REF_CHARS = Math.ceil(MAX_REF_BYTES / 3) * 4 + 256;
const VIDEO_SUBMIT_TIMEOUT_MS = 120_000;
const VIDEO_STATUS_TIMEOUT_MS = 60_000;
const MAX_IMAGE_BYTES = 30 * 1024 * 1024;
const MAX_VIDEO_BYTES = 250 * 1024 * 1024;
const MAX_EDIT_SOURCE_BYTES = 150 * 1024 * 1024;

export { MediaError } from "@/lib/client/errors";

export interface ImageGenerationInput {
  providerId: string;
  model: string;
  prompt: string;
  n?: number;
  aspect?: string;
  size?: string;
  quality?: string;
  resolution?: string;
  refs?: string[];
  signal?: AbortSignal;
  /** Max wait for the image API call; defaults to CLIENT_CONFIG.imageTimeoutMs. */
  timeoutMs?: number;
}

export interface ImageGenerationResult {
  files: MediaFile[];
  model: string;
  providerName: string;
}

export interface VideoSubmitInput {
  providerId: string;
  model: string;
  prompt: string;
  aspect?: string;
  duration?: number;
  resolution?: string;
  firstFrame?: string;
  lastFrame?: string;
  referenceImages?: string[];
  signal?: AbortSignal;
}

export interface VideoSubmitResult {
  requestId: string;
  providerName: string;
  model: string;
}

export interface VideoEditInput {
  providerId: string;
  model: string;
  prompt: string;
  sourceFileId: string;
  signal?: AbortSignal;
}

export interface VideoStatusInput {
  providerId: string;
  model: string;
  requestId: string;
  signal?: AbortSignal;
  onDownloading?: () => void;
}

export interface VideoStatusResult {
  status: "pending" | "running" | "done" | "failed";
  progress?: number;
  file?: MediaFile;
  error?: string;
}

interface ResolvedMedia {
  provider: StoredProvider;
  spec: MediaModelSpec;
  protocol: MediaProtocol;
}

async function resolveMedia(
  providerId: string,
  model: string,
  kind: MediaKind,
): Promise<ResolvedMedia> {
  if (!providerId) throw new MediaError(400, "invalid_request", "请选择服务商。");
  if (!model) throw new MediaError(400, "invalid_request", "请选择模型。");
  const provider = await getStoredProvider(providerId);
  if (!provider) throw new MediaError(400, "provider_not_found", "服务商不存在。");
  const item = provider.models.find(entry => entry.id === model);
  if (!item) throw new MediaError(400, "model_not_found", "模型不属于这个服务商。");
  const { spec, reason } = resolveMediaRoute(provider.baseUrl, item, kind);
  if (!spec) throw new MediaError(400, "unsupported_protocol", reason ?? "模型用途不匹配。");
  return { provider, spec, protocol: spec.protocol };
}

function validatePrompt(prompt: string): string {
  const value = prompt.trim();
  if (!value) throw new MediaError(400, "invalid_request", "请填写提示词。");
  if (new TextEncoder().encode(value).length > MAX_PROMPT_BYTES) {
    throw new MediaError(400, "invalid_request", "提示词过长（最多 4096 字节）。");
  }
  return value;
}

function isImageRef(value: string): boolean {
  if (!value || value.length > MAX_REF_CHARS) return false;
  if (/^data:image\/(?:png|jpeg|jpg|webp|gif);base64,/i.test(value)) return true;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

function encodeReference(spec: MediaModelSpec, value: string) {
  if (spec.transport !== "base64") return value;
  if (!value.startsWith("data:")) throw new MediaError(400, "invalid_request", "此渠道需要本地图片数据。");
  return value.slice(value.indexOf(",") + 1);
}

function validateImageRefs(refs: string[] | undefined, spec: MediaModelSpec): string[] {
  const values = Array.isArray(refs) ? refs : [];
  if (values.length > spec.maxRefs) {
    throw new MediaError(400, "invalid_request", `这个模型最多支持 ${spec.maxRefs} 张参考图。`);
  }
  if (spec.editOnly && values.length === 0) {
    throw new MediaError(400, "invalid_request", "这个模型必须上传至少一张参考图。");
  }
  if (values.some((value) => !isImageRef(value))) {
    throw new MediaError(400, "invalid_request", "参考图格式不支持或过大。");
  }
  return values;
}

function validateImageParams(
  spec: MediaModelSpec,
  input: ImageGenerationInput,
  n: number,
): { aspect?: string; size?: string; quality?: string } {
  if (!Number.isInteger(n) || n < 1 || n > spec.maxN) {
    throw new MediaError(400, "invalid_request", `这个模型每次只能生成 1–${spec.maxN} 张图片。`);
  }
  const autoAspect = input.aspect === "auto";
  if (autoAspect && !spec.autoAspect) {
    throw new MediaError(400, "invalid_request", "所选模型不支持自动画面比例。");
  }
  if (autoAspect && input.size) {
    throw new MediaError(400, "invalid_request", "自动比例和固定尺寸不能同时指定。");
  }
  if (!autoAspect && input.aspect && spec.ratios.length > 0 && !spec.ratios.includes(input.aspect)) {
    throw new MediaError(400, "invalid_request", "所选模型不支持这个画面比例。");
  }
  if (!autoAspect && input.aspect && spec.ratios.length === 0) {
    throw new MediaError(400, "invalid_request", "所选模型不支持指定画面比例。");
  }
  if (input.size && spec.sizes.length > 0 && !spec.sizes.includes(input.size)) {
    throw new MediaError(400, "invalid_request", "所选模型不支持这个图片尺寸。");
  }
  if (input.size && spec.sizes.length === 0) {
    throw new MediaError(400, "invalid_request", "所选模型不支持指定图片尺寸。");
  }
  if (input.quality && spec.qualities.length > 0 && !spec.qualities.includes(input.quality)) {
    throw new MediaError(400, "invalid_request", "所选模型不支持这个质量选项。");
  }
  if (input.quality && spec.qualities.length === 0) {
    throw new MediaError(400, "invalid_request", "所选模型不支持指定质量。");
  }
  if (
    input.resolution &&
    spec.resolutions.length > 0 &&
    !spec.resolutions.includes(input.resolution)
  ) {
    throw new MediaError(400, "invalid_request", "所选模型不支持这个清晰度。");
  }
  if (input.resolution && spec.resolutions.length === 0) {
    throw new MediaError(400, "invalid_request", "所选模型不支持指定清晰度。");
  }
  let size = input.size;
  if (!size && input.aspect && !autoAspect) {
    size = spec.aspectSizes[input.aspect];
  }
  if (!size && !autoAspect) size = spec.sizes[0];
  return {
    aspect: autoAspect ? undefined : input.aspect,
    size: autoAspect ? undefined : size,
    quality: input.quality,
  };
}

function validateFrame(value: string | undefined, name: string, spec: MediaModelSpec): string | undefined {
  if (value === undefined || value === "") return undefined;
  const image = localVideoImage(value);
  if (spec.protocol === "kling-video" && image?.mime === "image/webp") {
    throw new MediaError(400, "invalid_request", "可灵的本地图片需要 PNG 或 JPEG 格式。");
  }
  if (!image || image.bytes > (spec.maxVideoImageBytes ?? MAX_REF_BYTES)) {
    throw new MediaError(400, "invalid_request", name + "需为 PNG、JPEG 或 WebP 本地图片，且不得超过 "
      + Math.round((spec.maxVideoImageBytes ?? MAX_REF_BYTES) / 1_000_000) + " MB。");
  }
  return value;
}

function validateVideoReferenceImages(
  value: string[] | undefined,
  spec: MediaModelSpec,
): string[] {
  const values = Array.isArray(value) ? value : [];
  if (values.length === 0) return [];
  if (!spec.referenceVideo) {
    throw new MediaError(400, "invalid_request", "这个视频模型不支持参考图生成方式。");
  }
  if (values.length > spec.referenceVideo.maxImages) {
    throw new MediaError(
      400,
      "invalid_request",
      `这个模型最多支持 ${spec.referenceVideo.maxImages} 张参考图。`,
    );
  }
  return values.map((item, index) => {
    const validated = validateFrame(item, "参考图 " + (index + 1), spec);
    if (!validated) {
      throw new MediaError(400, "invalid_request", "参考图不能为空。");
    }
    return validated;
  });
}

function validateVideoParams(
  spec: MediaModelSpec,
  input: VideoSubmitInput,
  firstFrame: string | undefined,
  lastFrame: string | undefined,
  referenceImages: string[],
): { aspect?: string; duration?: number; resolution?: string } {
  const referenceMode = referenceImages.length > 0;
  const durationRange = referenceMode
    ? spec.referenceVideo?.duration ?? spec.duration
    : spec.duration;
  const resolutionOptions = referenceMode
    ? spec.referenceVideo?.resolutions ?? spec.resolutions
    : spec.resolutions;
  if (input.aspect && spec.ratios.length > 0 && !spec.ratios.includes(input.aspect)) {
    throw new MediaError(400, "invalid_request", "所选模型不支持这个视频比例。");
  }
  if (input.aspect && spec.ratios.length === 0) {
    throw new MediaError(400, "invalid_request", "所选模型不支持指定视频比例。");
  }
  if (durationRange && input.duration !== undefined) {
    if (
      !Number.isInteger(input.duration) ||
      input.duration < durationRange.min ||
      input.duration > durationRange.max
    ) {
      throw new MediaError(
        400,
        "invalid_request",
        `${referenceMode ? "参考图模式" : ""}视频时长必须为 ${durationRange.min}–${durationRange.max} 秒。`,
      );
    }
  }
  if (spec.durations && input.duration !== undefined && !spec.durations.includes(input.duration)) {
    throw new MediaError(400, "invalid_request", `该接口的可用时长为 ${spec.durations.join("、")} 秒。`);
  }
  if (
    input.resolution &&
    resolutionOptions.length > 0 &&
    !resolutionOptions.includes(input.resolution)
  ) {
    throw new MediaError(
      400,
      "invalid_request",
      referenceMode ? "参考图模式不支持这个清晰度。" : "所选模型不支持这个清晰度。",
    );
  }
  if (input.resolution && resolutionOptions.length === 0) {
    throw new MediaError(400, "invalid_request", "所选模型不支持指定清晰度。");
  }
  if (lastFrame && !spec.firstLastFrames) {
    throw new MediaError(400, "invalid_request", "所选模型暂不支持尾帧参考图。");
  }
  const refCount = (firstFrame ? 1 : 0) + (lastFrame ? 1 : 0);
  if (refCount > spec.maxRefs) {
    throw new MediaError(400, "invalid_request", "所选模型不支持这么多参考图。");
  }
  return {
    aspect: input.aspect ?? (firstFrame || lastFrame ? undefined : spec.ratios[0]),
    duration: input.duration ?? durationRange?.default,
    resolution: input.resolution ?? resolutionOptions[0],
  };
}

function endpoint(baseUrl: string, path: string): string {
  return `${baseUrl.replace(/\/+$/, "")}${path}`;
}

function originEndpoint(baseUrl: string, path: string): string {
  try {
    return `${new URL(baseUrl).origin}${path}`;
  } catch {
    return endpoint(baseUrl, path);
  }
}

function authHeaders(provider: StoredProvider): Record<string, string> {
  return {
    Authorization: `Bearer ${provider.apiKey}`,
    "Content-Type": "application/json",
    Accept: "application/json",
    "User-Agent": "lume-chat/1.0",
  };
}

function errorText(value: unknown): string {
  if (!value || typeof value !== "object") return "";
  const record = value as Record<string, unknown>;
  const error = record.error;
  if (error && typeof error === "object") {
    const nested = error as Record<string, unknown>;
    if (typeof nested.message === "string") return nested.message.slice(0, 300);
    if (typeof nested.code === "string") return nested.code.slice(0, 300);
  }
  if (typeof record.message === "string") return record.message.slice(0, 300);
  if (typeof record.reason === "string") return record.reason.slice(0, 300);
  return "";
}

function throwUpstreamError(status: number, body: unknown): never {
  const detail = errorText(body);
  if (status === 401 || status === 403) {
    throw new MediaError(502, "auth_error", friendlyHttpError(status, detail, "media"));
  }
  if (status === 429) {
    throw new MediaError(429, "rate_limited", friendlyHttpError(status, detail, "media"));
  }
  if (status === 400 || status === 404 || status === 422) {
    throw new MediaError(
      400,
      "provider_rejected",
      detail || friendlyHttpError(status, undefined, "media"),
    );
  }
  throw new MediaError(
    502,
    "provider_unavailable",
    detail || friendlyHttpError(status >= 500 ? status : 502, undefined, "media"),
  );
}

function parseJsonText(text: string | undefined): unknown {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function requestJson(
  url: string,
  method: "GET" | "POST",
  headers: Record<string, string>,
  body: string | undefined,
  signal: AbortSignal | undefined,
  timeoutMs: number,
  multipart?: { fields: Record<string, string>; fileBase64?: string; fileMime?: string; fileName?: string; fileField?: "input_reference" | "image" },
  options?: { direct?: boolean; decode?: (text: string) => unknown },
): Promise<unknown> {
  if (signal?.aborted) throw new MediaError(499, "client_aborted", "请求已取消。");
  const requestId = newRequestId("media");
  const cancel = () => {
    void LumeHttp.cancel({ requestId }).catch(() => {
      /* The call may have already settled. */
    });
  };
  signal?.addEventListener("abort", cancel, { once: true });
  let response: NativeJsonResult;
  try {
    response =
      method === "GET"
        ? await LumeHttp.getJson({ url, headers, requestId, timeoutMs, direct: options?.direct })
        : multipart ? await LumeHttp.postMultipart({
            ...multipart, url, headers, requestId, timeoutMs, direct: options?.direct,
            fileField: multipart.fileField ?? "input_reference",
          })
        : await LumeHttp.postJson({
            url,
            headers,
            body: body ?? "",
            direct: options?.direct,
            requestId,
            timeoutMs,
          });
  } catch (error) {
    if (signal?.aborted) throw new MediaError(499, "client_aborted", "请求已取消。");
    const message = error instanceof Error ? error.message : String(error ?? "");
    if (/timeout|timed out|InterruptedIOException/i.test(message)) {
      throw new MediaError(504, "upstream_timeout", friendlyNetworkError(error));
    }
    throw new MediaError(502, "network_error", friendlyNetworkError(error));
  } finally {
    signal?.removeEventListener("abort", cancel);
  }
  if (signal?.aborted || response.cancelled) {
    throw new MediaError(499, "client_aborted", "请求已取消。");
  }
  if (!response.ok) {
    const errorBody = options?.direct ? null : parseJsonText(response.error) ?? response.error ?? null;
    throwUpstreamError(response.status ?? 0, errorBody);
  }
  if (options?.decode) {
    try { return options.decode(response.body ?? ""); } catch {
      throw new MediaError(502, "invalid_response", "服务商返回了无法解析的结果。");
    }
  }
  return parseJsonText(response.body);
}

interface ImageRow {
  url?: unknown;
  b64_json?: unknown;
}

function imageRows(protocol: MediaProtocol, body: unknown): ImageRow[] {
  if (!body || typeof body !== "object") return [];
  const record = body as Record<string, unknown>;
  const list = protocol === "silicon-image" ? record.images : record.data;
  if (!Array.isArray(list)) return [];
  return list.filter((item): item is ImageRow => Boolean(item) && typeof item === "object");
}

function imageRequest(
  provider: StoredProvider,
  spec: MediaModelSpec,
  protocol: MediaProtocol,
  prompt: string,
  input: ImageGenerationInput,
  refs: string[],
  n: number,
): { url: string; body: Record<string, unknown> } {
  const base = provider.baseUrl.replace(/\/+$/, "");
  if (protocol === "openai-gpt-image") {
    const body: Record<string, unknown> = { model: spec.id, prompt, n };
    const params = validateImageParams(spec, input, n);
    if (params.size) body.size = params.size;
    if (params.quality) body.quality = params.quality;
    if (refs.length) {
      body.images = refs.map((url) => ({ image_url: url }));
    }
    return {
      url: endpoint(base, refs.length ? "/images/edits" : "/images/generations"),
      body,
    };
  }
  if (protocol === "grok-image") {
    const params = validateImageParams(spec, input, n);
    const body: Record<string, unknown> = {
      model: spec.id,
      prompt,
      n,
      response_format: "url",
      ...(params.aspect ? { aspect_ratio: params.aspect } : {}),
      ...(input.resolution ? { resolution: input.resolution } : {}),
    };
    if (refs.length) {
      if (refs.length === 1) {
        body.image = { url: refs[0] };
      } else {
        body.images = refs.map((url) => ({ url }));
      }
      return { url: endpoint(base, "/images/edits"), body };
    }
    if (input.quality) body.quality = input.quality;
    return { url: endpoint(base, "/images/generations"), body };
  }
  if (protocol === "silicon-image") {
    if (refs.length > 3) {
      throw new MediaError(400, "invalid_request", "SiliconFlow 图片模型最多支持 3 张参考图。");
    }
    const params = validateImageParams(spec, input, 1);
    const body: Record<string, unknown> = { model: spec.id, prompt };
    if (!spec.editOnly && params.size) body.image_size = params.size;
    if (refs.length) {
      if (spec.maxRefs > 1) {
        body.image = refs[0];
        if (refs[1]) body.image2 = refs[1];
        if (refs[2]) body.image3 = refs[2];
      } else {
        body.image = refs[0];
      }
    }
    return { url: endpoint(base, "/images/generations"), body };
  }
  if (protocol === "minimax-image") {
    const params = validateImageParams(spec, input, n);
    const body: Record<string, unknown> = {
      model: spec.id,
      prompt,
      n,
      response_format: "url",
    };
    if (refs.length) {
      body.images = refs.map((imageUrl) => ({ image_url: imageUrl }));
    }
    if (input.size) {
      if (params.size) body.size = params.size;
    } else if (params.aspect || spec.autoAspect) {
      body.size = "auto";
      body.aspect_ratio = params.aspect ?? "auto";
      body.area = "2K";
    } else if (params.size) {
      body.size = params.size;
    }
    return {
      url: originEndpoint(
        base,
        refs.length ? "/v1/images/edits" : "/v1/images/generations",
      ),
      body,
    };
  }
  throw new MediaError(400, "unsupported_protocol", "这个图片模型暂时无法通过 Lume 调用。");
}

export async function generateImages(
  input: ImageGenerationInput,
): Promise<ImageGenerationResult> {
  const prompt = validatePrompt(input.prompt);
  const resolved = await resolveMedia(input.providerId, input.model, "image");
  const n = input.n ?? 1;
  validateImageParams(resolved.spec, input, n);
  const refs = validateImageRefs(input.refs, resolved.spec);
  const timeoutMs =
    typeof input.timeoutMs === "number" &&
    Number.isFinite(input.timeoutMs) &&
    input.timeoutMs > 0
      ? input.timeoutMs
      : CLIENT_CONFIG.imageTimeoutMs;
  const request = imageRequest(
    resolved.provider,
    resolved.spec,
    resolved.protocol,
    prompt,
    input,
    refs.map(ref => encodeReference(resolved.spec, ref)),
    n,
  );
  const body = await requestJson(
    request.url,
    "POST",
    authHeaders(resolved.provider),
    JSON.stringify(request.body),
    input.signal,
    timeoutMs,
  );
  const rows = imageRows(resolved.protocol, body);
  if (rows.length === 0) {
    throw new MediaError(502, "invalid_response", "服务商没有返回图片。");
  }
  const files: MediaFile[] = [];
  for (const row of rows.slice(0, n)) {
    if (typeof row.b64_json === "string" && row.b64_json) {
      try {
        const saved = await LumeFiles.saveImageBase64({ data: row.b64_json });
        files.push(toMediaFile(saved));
      } catch {
        throw new MediaError(502, "invalid_response", "服务商返回的图片内容无法解析。");
      }
    } else if (typeof row.url === "string" && row.url) {
      try {
        const saved = await LumeFiles.downloadMedia({
          url: row.url,
          kind: "image",
          maxBytes: MAX_IMAGE_BYTES,
          timeoutMs: 120_000,
        });
        files.push(toMediaFile(saved));
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error ?? "");
        throw new MediaError(
          502,
          "download_failed",
          /401/.test(message)
            ? "服务商返回的图片需要额外鉴权，无法下载。"
            : "下载生成图片失败。",
        );
      }
    }
  }
  if (files.length === 0) {
    throw new MediaError(502, "invalid_response", "服务商没有返回可用的图片。");
  }
  recordSuccess(resolved.provider, resolved.spec.id, "image", resolved.protocol);
  return {
    files,
    model: resolved.spec.id,
    providerName: resolved.provider.name,
  };
}

function videoRequest(
  provider: StoredProvider,
  spec: MediaModelSpec,
  protocol: MediaProtocol,
  prompt: string,
  firstFrame: string | undefined,
  lastFrame: string | undefined,
  referenceImages: string[],
  params: { aspect?: string; duration?: number; resolution?: string },
): { url: string; body: Record<string, unknown> } {
  const base = provider.baseUrl.replace(/\/+$/, "");
  if (protocol === "silicon-video") {
    if (referenceImages.length > 0) {
      throw new MediaError(400, "invalid_request", "这个视频模型不支持参考图生成方式。");
    }
    const images: Array<{ url: string; role: "first_frame" | "last_frame" }> = [];
    if (firstFrame) images.push({ url: firstFrame, role: "first_frame" });
    if (lastFrame) images.push({ url: lastFrame, role: "last_frame" });
    const body: Record<string, unknown> = {
      model: spec.id,
      prompt,
      duration: params.duration ?? 5,
      resolution: params.resolution ?? spec.resolutions[0] ?? "768p",
      ratio: params.aspect ?? spec.ratios[0] ?? "16:9",
    };
    if (images.length) body.images = images;
    return { url: endpoint(base, "/video/submit"), body };
  }
  if (protocol === "xai-video") {
    const body: Record<string, unknown> = {
      model: spec.id,
      prompt,
      duration: params.duration ?? spec.duration?.default ?? 8,
    };
    if (params.aspect) body.aspect_ratio = params.aspect;
    if (params.resolution) body.resolution = params.resolution;
    if (firstFrame) body.image = { url: firstFrame };
    if (lastFrame) body.last_frame = { url: lastFrame };
    if (referenceImages.length > 0) {
      body.reference_images = referenceImages.map((url) => ({ url }));
    }
    return { url: endpoint(base, "/videos/generations"), body };
  }
  if (protocol === "minimax-video") {
    const content: Array<Record<string, unknown>> = [{ type: "text", text: prompt }];
    if (referenceImages.length > 0) {
      for (const url of referenceImages) {
        content.push({ type: "image_url", image_url: { url }, role: "reference_image" });
      }
    } else {
      if (firstFrame) {
        content.push({ type: "image_url", image_url: { url: firstFrame }, role: "first_frame" });
      }
      if (lastFrame) {
        content.push({ type: "image_url", image_url: { url: lastFrame }, role: "last_frame" });
      }
    }
    const body: Record<string, unknown> = {
      model: spec.id,
      content,
      resolution: params.resolution ?? spec.resolutions[0] ?? "768P",
      duration: params.duration ?? spec.duration?.default ?? 5,
    };
    if (firstFrame || lastFrame) {
      body.ratio = "adaptive";
    } else if (params.aspect) {
      body.ratio = params.aspect;
    }
    return { url: originEndpoint(base, "/v2/video_generation"), body };
  }
  throw new MediaError(400, "unsupported_protocol", "这个视频模型暂时无法通过 Lume 调用。");
}

export async function submitVideo(input: VideoSubmitInput): Promise<VideoSubmitResult> {
  const prompt = validatePrompt(input.prompt);
  const resolved = await resolveMedia(input.providerId, input.model, "video");
  const firstFrame = validateFrame(input.firstFrame, "首帧", resolved.spec);
  const lastFrame = validateFrame(input.lastFrame, "尾帧", resolved.spec);
  const referenceImages = validateVideoReferenceImages(input.referenceImages, resolved.spec);
  const issue = frameError(resolved.spec, !!firstFrame, !!lastFrame, referenceImages.length);
  if (issue) throw new MediaError(400, "invalid_request", issue);
  const maxRequestBytes = resolved.spec.maxVideoRequestBytes;
  if (maxRequestBytes) {
    const total = [...referenceImages, firstFrame, lastFrame].reduce((sum, image) => sum + (image?.length ?? 0), 0);
    if (total + new TextEncoder().encode(prompt).byteLength > maxRequestBytes) {
      throw new MediaError(400, "invalid_request", "本次图片总大小超过服务商请求限制，请缩小图片后重试。");
    }
  }
  const params = validateVideoParams(
    resolved.spec,
    input,
    firstFrame,
    lastFrame,
    referenceImages,
  );
  const official = officialVideoProtocol(hostOf(resolved.provider.baseUrl));
  if (official === resolved.protocol) {
    const options = { direct: true, decode: official === "pixverse-video" ? parsePixVerseJson : undefined };
    const send = (value: string | undefined) => value && encodeReference(resolved.spec, value);
    let images = { first: send(firstFrame), last: send(lastFrame), references: referenceImages.map(image => send(image)!) };
    if (official === "pixverse-video") {
      const upload = async (value: string | undefined) => {
        if (!value) return undefined;
        const file = localVideoImage(value)!;
        const raw = await requestJson(originEndpoint(resolved.provider.baseUrl, "/openapi/v2/image/upload"),
          "POST", await officialVideoHeaders(official, resolved.provider.apiKey), undefined,
          input.signal, VIDEO_SUBMIT_TIMEOUT_MS, { fields: {}, fileBase64: file.data,
            fileMime: file.mime, fileName: "reference." + file.mime.split("/")[1], fileField: "image" }, options);
        return pixUploadedImageId(raw);
      };
      const first = await upload(firstFrame);
      const last = await upload(lastFrame);
      const references: string[] = [];
      for (const value of referenceImages) references.push((await upload(value))!);
      images = { first, last, references };
    }
    const request = buildOfficialVideoRequest(official, resolved.spec.id, prompt, images, params);
    const serialized = official === "pixverse-video" ? stringifyPixVerseVideo(request.body) : JSON.stringify(request.body);
    if (maxRequestBytes && serialized.length * 3 > maxRequestBytes &&
        new TextEncoder().encode(serialized).byteLength > maxRequestBytes) {
      throw new MediaError(400, "invalid_request", "本次图片总大小超过服务商请求限制，请缩小图片后重试。");
    }
    const result = await requestJson(originEndpoint(resolved.provider.baseUrl, request.path), "POST",
      await officialVideoHeaders(official, resolved.provider.apiKey, true, request.taskType !== "tasks"), serialized,
      input.signal, VIDEO_SUBMIT_TIMEOUT_MS, undefined, options);
    const requestId = officialVideoTaskId(official, result, request.taskType);
    if (!validVideoTaskId(requestId)) throw new MediaError(502, "invalid_response", "服务商没有返回视频任务 ID。");
    return { requestId, providerName: resolved.provider.name, model: resolved.spec.id };
  }
  const request = resolved.protocol === "openai-video"
    ? { url: endpoint(resolved.provider.baseUrl, "/videos"), body: null }
    : videoRequest(
    resolved.provider,
    resolved.spec,
    resolved.protocol,
    prompt,
    firstFrame && encodeReference(resolved.spec, firstFrame),
    lastFrame && encodeReference(resolved.spec, lastFrame),
    referenceImages.map(ref => encodeReference(resolved.spec, ref)),
    params,
  );
  let multipart: Parameters<typeof requestJson>[6];
  if (resolved.protocol === "openai-video") {
    const fields = { model: resolved.spec.id, prompt } as Record<string, string>;
    if (params.duration !== undefined) fields.seconds = String(params.duration);
    const size = openAiVideoSize(params.aspect, params.resolution);
    if (size) fields.size = size;
    multipart = { fields };
    if (firstFrame) {
      const file = /^data:image\/(jpeg|jpg|png|webp);base64,([a-z0-9+/]+={0,2})$/i.exec(firstFrame);
      if (!file) throw new MediaError(400, "invalid_request", "首帧需要 PNG、JPEG 或 WebP 本地图片。");
      const extension = file[1].toLowerCase().replace("jpg", "jpeg");
      multipart = { fields, fileBase64: file[2], fileMime: `image/${extension}`, fileName: `reference.${extension}` };
    }
  }
  const body = await requestJson(
    request.url,
    "POST",
    authHeaders(resolved.provider),
    JSON.stringify(request.body),
    input.signal,
    VIDEO_SUBMIT_TIMEOUT_MS,
    multipart,
    resolved.protocol === "minimax-video" ? { direct: true } : undefined,
  );
  const record = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const requestId =
    typeof record.requestId === "string"
      ? record.requestId
      : typeof record.request_id === "string"
        ? record.request_id
        : typeof record.task_id === "string"
          ? record.task_id
          : typeof record.id === "string" ? record.id : "";
  if (!validVideoTaskId(requestId)) {
    throw new MediaError(502, "invalid_response", "服务商没有返回视频任务 ID。");
  }
  return {
    requestId,
    providerName: resolved.provider.name,
    model: resolved.spec.id,
  };
}

export async function submitVideoEdit(input: VideoEditInput): Promise<VideoSubmitResult> {
  const prompt = validatePrompt(input.prompt);
  const resolved = await resolveMedia(input.providerId, input.model, "video");
  if (resolved.protocol !== "xai-video" || !resolved.spec.supportsEdit) {
    throw new MediaError(400, "unsupported_protocol", "当前模型不支持视频二次编辑。");
  }
  const sourceFileId = input.sourceFileId.trim();
  if (!/^vid-[0-9a-f-]{36}\.(mp4|webm)$/i.test(sourceFileId)) {
    throw new MediaError(400, "invalid_source", "视频源文件标识不正确。");
  }
  if (!sourceFileId.toLowerCase().endsWith(".mp4")) {
    throw new MediaError(400, "invalid_source", "视频编辑目前只支持 MP4 源文件。");
  }
  let available = false;
  let info: NativeMediaInfo;
  try {
    info = await LumeFiles.mediaInfo({ id: sourceFileId });
    available = Boolean(info.exists);
  } catch {
    available = false;
    info = { exists: false };
  }
  if (!available) {
    throw new MediaError(400, "source_not_found", "找不到上一段视频，请重新生成后再试。");
  }
  if ((info.bytes ?? 0) > MAX_EDIT_SOURCE_BYTES) {
    throw new MediaError(400, "source_too_large", "这段视频过大，暂时无法编辑。");
  }
  if (typeof info.durationMs === "number" && info.durationMs > 8800) {
    throw new MediaError(400, "source_too_long", "视频编辑只支持 8.7 秒以内的源视频。");
  }
  let base64 = "";
  try {
    base64 = (await LumeFiles.readMediaBase64({ id: sourceFileId })).base64;
  } catch {
    throw new MediaError(400, "source_not_found", "找不到上一段视频，请重新生成后再试。");
  }
  const dataUrl = `data:video/mp4;base64,${base64}`;
  const base = resolved.provider.baseUrl.replace(/\/+$/, "");
  const body = await requestJson(
    endpoint(base, "/videos/edits"),
    "POST",
    authHeaders(resolved.provider),
    JSON.stringify({
      model: resolved.spec.id,
      prompt,
      video: { url: dataUrl },
    }),
    input.signal,
    VIDEO_SUBMIT_TIMEOUT_MS,
  );
  const record = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const requestId =
    typeof record.requestId === "string"
      ? record.requestId
      : typeof record.request_id === "string"
        ? record.request_id
        : typeof record.task_id === "string"
          ? record.task_id
          : "";
  if (!requestId) {
    throw new MediaError(502, "invalid_response", "服务商没有返回视频任务 ID。");
  }
  return {
    requestId,
    providerName: resolved.provider.name,
    model: resolved.spec.id,
  };
}

function parseVideoStatus(
  protocol: MediaProtocol,
  body: unknown,
): { status: VideoStatusResult["status"]; progress?: number; url?: string; error?: string } {
  if (!body || typeof body !== "object") return { status: "running" };
  const record = body as Record<string, unknown>;
  if (protocol === "silicon-video") {
    const status = record.status;
    const videos = (record.results as Record<string, unknown> | undefined)?.videos;
    const first =
      Array.isArray(videos) && videos[0] && typeof videos[0] === "object"
        ? (videos[0] as Record<string, unknown>)
        : undefined;
    const url = typeof first?.url === "string" ? first.url : undefined;
    if (status === "Succeed") return { status: "done", progress: 100, url };
    if (status === "Failed") {
      return {
        status: "failed",
        error: typeof record.reason === "string" ? record.reason.slice(0, 300) : "视频生成失败。",
      };
    }
    if (status === "InProgress") return { status: "running" };
    return { status: "pending" };
  }
  if (protocol === "xai-video") {
    const status = record.status;
    const video = record.video;
    const url =
      video && typeof video === "object" && typeof (video as Record<string, unknown>).url === "string"
        ? ((video as Record<string, unknown>).url as string)
        : undefined;
    const progress =
      typeof record.progress === "number" && Number.isFinite(record.progress)
        ? Math.max(0, Math.min(100, record.progress))
        : undefined;
    if (status === "done") return { status: "done", progress: 100, url };
    if (status === "failed" || status === "expired" || status === "cancelled") {
      const error = record.error;
      const message =
        error &&
        typeof error === "object" &&
        typeof (error as Record<string, unknown>).message === "string"
          ? ((error as Record<string, unknown>).message as string).slice(0, 300)
          : "视频生成失败。";
      return { status: "failed", error: message };
    }
    return { status: progress !== undefined && progress > 0 ? "running" : "pending", progress };
  }
  if (protocol === "minimax-video") {
    const task =
      record.task && typeof record.task === "object"
        ? (record.task as Record<string, unknown>)
        : record;
    const status = typeof task.status === "string" ? task.status : "";
    const content =
      task.content && typeof task.content === "object"
        ? (task.content as Record<string, unknown>)
        : undefined;
    const url = typeof content?.url === "string" ? content.url : undefined;
    if (status === "succeeded" || status === "completed") {
      return { status: "done", progress: 100, url };
    }
    if (status === "failed" || status === "cancelled") {
      return { status: "failed", error: errorText(task) || "视频生成失败。" };
    }
    if (status === "running" || status === "processing") {
      return { status: "running" };
    }
    return { status: "pending" };
  }
  return { status: "running" };
}

const videoContentEndpoint = (protocol: MediaProtocol) =>
  protocol === "openai-video";

export async function getVideoStatus(input: VideoStatusInput): Promise<VideoStatusResult> {
  const resolved = await resolveMedia(input.providerId, input.model, "video");
  const requestId = input.requestId.trim();
  if (!validVideoTaskId(requestId)) {
    throw new MediaError(400, "invalid_request", "视频任务 ID 不正确。");
  }
  const base = resolved.provider.baseUrl.replace(/\/+$/, "");
  let url: string;
  let method: "GET" | "POST";
  let body: string | undefined;
  const candidate = officialVideoProtocol(hostOf(base));
  const official = candidate === resolved.protocol ? candidate : undefined;
  if (official) {
    url = originEndpoint(base, officialVideoStatusPath(official, requestId));
    method = "GET";
  } else if (resolved.protocol === "silicon-video") {
    url = endpoint(base, "/video/status");
    method = "POST";
    body = JSON.stringify({ requestId });
  } else if (resolved.protocol === "xai-video" || videoContentEndpoint(resolved.protocol)) {
    url = endpoint(base, `/videos/${encodeURIComponent(requestId)}`);
    method = "GET";
  } else if (resolved.protocol === "minimax-video") {
    url = originEndpoint(base, `/v2/query/video_generation/${encodeURIComponent(requestId)}`);
    method = "GET";
  } else {
    throw new MediaError(400, "unsupported_protocol", "这个视频模型暂时无法查询任务。");
  }
  const bodyData = await requestJson(
    url,
    method,
    official ? await officialVideoHeaders(official, resolved.provider.apiKey, false, !requestId.startsWith("tasks:")) : authHeaders(resolved.provider),
    body,
    input.signal,
    VIDEO_STATUS_TIMEOUT_MS,
    undefined,
    official || resolved.protocol === "minimax-video" ? { direct: true, decode: official === "pixverse-video" ? parsePixVerseJson : undefined } : undefined,
  );
  const usesContent = videoContentEndpoint(resolved.protocol);
  const parsed = official ? parseOfficialVideoStatus(official, bodyData) : usesContent ? parseCompatibleVideoStatus(bodyData) : parseVideoStatus(resolved.protocol, bodyData);
  if (parsed.status === "failed") {
    return { status: "failed", error: parsed.error ?? "视频生成失败。" };
  }
  if (parsed.status !== "done") {
    return { status: parsed.status, progress: parsed.progress };
  }
  const resultUrl = usesContent ? `${url}/content` : "url" in parsed && typeof parsed.url === "string" ? parsed.url : undefined;
  if (!resultUrl || (official && !resultUrl.toLowerCase().startsWith("https://"))) {
    return { status: "failed", error: "服务商没有返回有效的视频下载地址。" };
  }
  if (input.signal?.aborted) throw new MediaError(499, "client_aborted", "请求已取消。");
  const downloadId = newRequestId("video-download");
  const cancelDownload = () => { void LumeFiles.cancelMediaDownload({ requestId: downloadId }).catch(() => {}); };
  input.signal?.addEventListener("abort", cancelDownload, { once: true });
  try {
    input.onDownloading?.();
    const saved = await LumeFiles.downloadMedia({
      url: resultUrl,
      kind: "video",
      ...(usesContent && resolved.provider.apiKey ? { headers: { Authorization: `Bearer ${resolved.provider.apiKey}` } } : {}),
      maxBytes: MAX_VIDEO_BYTES,
      timeoutMs: 360_000,
      requestId: downloadId,
    });
    if (input.signal?.aborted) throw new MediaError(499, "client_aborted", "请求已取消。");
    recordSuccess(resolved.provider, resolved.spec.id, "video", resolved.protocol);
    return { status: "done", progress: 100, file: toMediaFile(saved) };
  } catch {
    if (input.signal?.aborted) throw new MediaError(499, "client_aborted", "请求已取消。");
    return { status: "failed", error: "下载生成的视频失败，请稍后重试。" };
  } finally {
    input.signal?.removeEventListener("abort", cancelDownload);
  }
}

export async function saveMediaToDownloads(file: MediaFile): Promise<string> {
  if (!Capacitor.isNativePlatform()) {
    const link = document.createElement("a");
    link.href = file.url;
    link.download = file.id;
    link.click();
    return "浏览器下载";
  }
  try {
    const result = await LumeFiles.saveToDownloads({ id: file.id, displayName: file.id });
    return result.location || "系统下载目录";
  } catch {
    throw new MediaError(500, "save_failed", "保存到下载目录失败，请稍后重试。");
  }
}
