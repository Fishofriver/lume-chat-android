import { catalogEntry, hostOf, inferProtocol, inferUse, lookupId, SUPPORTED_MEDIA_PROTOCOLS, unknownSpec,
  type MediaKind, type MediaProtocol } from "@/lib/media-catalog";
import { officialVideoProfile, officialVideoProtocol } from "@/lib/official-video-catalog";
import { sanitizeModelCapabilities } from "@/lib/client/model-capabilities";
import type { CapabilitySetting, MediaModelOption, MediaOverrides, ModelOption, ModelRouting, ModelUse, ProviderApiStyle } from "@/lib/types";

export const USE_LABELS: Record<ModelUse, string> = {
  chat: "对话", image: "生图", video: "生视频", audio: "语音", other: "其他",
};
export const USES = Object.keys(USE_LABELS) as ModelUse[];
export const PROTOCOL_NAMES: Record<MediaProtocol, string> = {
  "openai-gpt-image": "OpenAI Images", "grok-image": "Grok Images",
  "silicon-image": "硅基流动图片", "silicon-video": "硅基流动视频",
  "minimax-image": "MiniMax 图片", "minimax-video": "MiniMax 视频", "xai-video": "xAI 视频",
  "openai-video": "OpenAI 兼容视频（表单）", "ark-video": "火山方舟视频",
  "kling-video": "可灵官方视频", "dashscope-video": "阿里云百炼视频", "pixverse-video": "PixVerse 视频",
  "vidu-video": "Vidu 视频",
};
export const TRANSPORT_NAMES = {
  "data-url": "图片直传 · Data URL", base64: "纯 Base64", url: "公网链接", file: "文件上传", asset: "素材 ID",
};
export const FLAG_KEYS = ["text", "references", "first", "last", "pair", "edit"] as const;
const CHAT_ENDPOINTS = new Map<string, ProviderApiStyle>([
  ["openai-response", "responses"], ["anthropic", "messages"], ["openai", "chat"], ["chat", "chat"],
]);
const CHAT_STYLES = ["chat", "messages", "responses"] as const;
const record = (v: unknown): v is Record<string, unknown> => Boolean(v && typeof v === "object" && !Array.isArray(v));
function list(v: unknown): string[] {
  return Array.isArray(v) ? Array.from(new Set(v.filter((x): x is string => typeof x === "string")
    .map(x => x.trim()).filter(x => x && x.length <= 64 && !/[\r\n]/.test(x)))) : [];
}
function setting(value: unknown): CapabilitySetting | undefined {
  if (value === true || value === "on") return "on";
  if (value === false || value === "off") return "off";
}
export function sanitizeRouting(value: unknown): ModelRouting | undefined {
  if (!record(value)) return;
  const out: ModelRouting = {};
  const uses = USES.filter(k => list(value.uses).includes(k));
  if (uses.length) out.uses = uses;
  if (CHAT_STYLES.some(s => s === value.chat)) out.chat = value.chat as ProviderApiStyle;
  for (const kind of ["image", "video"] as const) {
    const input = value[kind];
    if (!record(input)) continue;
    const opts: MediaOverrides = {};
    const protocol = SUPPORTED_MEDIA_PROTOCOLS.find(p => p === input.protocol && p.endsWith(`-${kind}`));
    if (protocol) opts.protocol = protocol;
    if (typeof input.transport === "string" && Object.hasOwn(TRANSPORT_NAMES, input.transport)) {
      opts.transport = input.transport as MediaOverrides["transport"];
    }
    for (const key of FLAG_KEYS) {
      const flag = setting(input[key]);
      if (flag) opts[key] = flag;
    }
    for (const key of ["maxImages", "maxN", "minSeconds", "maxSeconds"] as const) {
      const number = input[key];
      const limit = key.endsWith("Seconds") ? 3600
        : key === "maxImages" && kind === "video" ? Number.MAX_SAFE_INTEGER : 100;
      if (typeof number === "number" && Number.isSafeInteger(number) && number > 0 && number <= limit) opts[key] = number;
    }
    for (const key of ["ratios", "sizes", "qualities", "resolutions"] as const) {
      const items = list(input[key]);
      if (items.length) opts[key] = items;
    }
    if (Object.keys(opts).length) out[kind] = opts;
  }
  if (Object.keys(out).length) return out;
}

export function sanitizeDeclaration(value: unknown): ModelOption["declared"] {
  if (!record(value)) return;
  const info = sanitizeRouting(value);
  const endpoints = list(value.endpoints);
  const capabilities = sanitizeModelCapabilities(value.capabilities);
  if (info || endpoints.length || capabilities) return {
    ...info, ...(endpoints.length ? { endpoints } : {}), ...(capabilities ? { capabilities } : {}),
  };
}

/** Accept only recognized metadata. Remote data cannot set local overrides or verification. */
export function readDeclaration(raw: Record<string, unknown>): ModelOption["declared"] {
  const caps = record(raw.capabilities) ? raw.capabilities : {};
  const arch = record(raw.architecture) ? raw.architecture : {};
  const endpoints = list(raw.supported_endpoint_types ?? raw.endpoints).map(s => s.toLowerCase());
  const modalities = list(raw.output_modalities ?? arch.output_modalities ?? caps.output_modalities);
  const use = new Set<ModelUse>();
  for (const token of [...modalities, raw.type, raw.model_type, raw.kind, raw.object]) {
    if (typeof token !== "string") continue;
    const name = token.trim().toLowerCase();
    if (/^(chat|text|llm|chat-completion)$/.test(name)) use.add("chat");
    if (/^(image|images|image[_-]generation|text-to-image)$/.test(name)) use.add("image");
    if (/^(video|video[_-]generation|image-to-video|text-to-video)$/.test(name)) use.add("video");
    if (/^(audio|speech|tts|asr)$/.test(name)) use.add("audio");
    if (/^(embedding|rerank|ocr|moderation)$/.test(name)) use.add("other");
  }
  if (endpoints.some(e => /^(openai-video|video|videos|\/v1\/videos)$/.test(e))) use.add("video");
  if (endpoints.some(e => /^(openai-image|image|images|\/v1\/images\/generations)$/.test(e))) use.add("image");
  if (caps.text_to_image === true || caps.image_generation === true) use.add("image");
  if (caps.text_to_video === true || caps.video_generation === true) use.add("video");
  if (endpoints.some(e => /^(starai-audio|audio|transcription)$/.test(e))) use.add("audio");
  const inputs = list(raw.input_modalities ?? arch.input_modalities);
  const options = {
    references: setting(caps.reference_images ?? caps.references), first: setting(caps.first_frame),
    last: setting(caps.last_frame), pair: setting(caps.first_last_frames), edit: setting(caps.edit),
    maxImages: caps.max_reference_images, maxN: caps.max_n, ratios: caps.aspect_ratios,
    resolutions: caps.resolutions, sizes: caps.sizes, qualities: caps.qualities,
    minSeconds: caps.min_duration, maxSeconds: caps.max_duration, transport: caps.transport,
  };
  return sanitizeDeclaration({
    uses: [...use], endpoints,
    chat: endpoints.length === 1 ? CHAT_ENDPOINTS.get(endpoints[0]) : undefined,
    image: { ...options, text: setting(caps.text_to_image) },
    video: { ...options, text: setting(caps.text_to_video) },
    capabilities: {
      vision: setting(caps.vision) ?? (inputs.includes("image") ? "on" : undefined),
      tools: setting(caps.tools ?? caps.function_calling), reasoning: setting(caps.reasoning),
    },
  });
}

export function isStarChannel(baseUrl: string) {
  const host = hostOf(baseUrl);
  return ["starlinkaisite.com", "starailink.top"].some(domain => host === domain || host.endsWith(`.${domain}`));
}

export function identifyModel(baseUrl: string, model: ModelOption) {
  const known = catalogEntry(model.id);
  const alias = inferUse(model.id);
  const endpoints = model.declared?.endpoints ?? [];
  const official = officialVideoProtocol(hostOf(baseUrl));
  const officialVideo = official && officialVideoProfile(official, model.id);
  const fallback = alias ?? (endpoints.some(e => CHAT_ENDPOINTS.has(e)) ? "chat" : undefined);
  const inferred: ModelUse[] = fallback ? [fallback] : [];
  const legacyStarVideo = isStarChannel(baseUrl) && (alias === "video" || /^(?:minimax_h3_|vidu[-_]|seedance)/i.test(lookupId(model.id).split("/").pop() ?? ""));
  const auto = officialVideo || legacyStarVideo
    ? ["video" as const, ...(model.declared?.uses ?? []).filter(use => use !== "chat" && use !== "video")]
    : model.declared?.uses ?? inferred;
  // A successful call provides positive evidence of a supported use.
  const verified = (model.verified?.uses ?? []).filter(use => !(officialVideo || legacyStarVideo) || use !== "chat");
  const uses = model.routing?.uses ?? (verified.length ? Array.from(new Set([...verified, ...auto])) : auto);
  const source = model.routing?.uses ? "手动设置" : officialVideo ? "官方视频目录" : verified.length ? "调用成功"
    : model.declared?.uses ? "接口声明" : known ? "内置目录" : alias ? "名称推断" : fallback ? "接口推断" : "未识别";
  return { uses, source };
}

export function chatModel(model: ModelOption, baseUrl: string) {
  return identifyModel(baseUrl, model).uses.includes("chat");
}
export function chatProtocol(model: ModelOption, fallback: ProviderApiStyle): ProviderApiStyle {
  return model.routing?.chat ?? model.verified?.chat ?? model.declared?.chat ?? fallback;
}
export function chatCapabilities(model: ModelOption) {
  return sanitizeModelCapabilities({ ...model.declared?.capabilities, ...model.capabilities });
}

export interface MediaRoute {
  spec?: MediaModelOption & { protocol: MediaProtocol };
  reason?: string;
  settings: MediaOverrides;
  source: string;
}
const enabled = (value: CapabilitySetting | undefined, fallback: boolean) => value === "on" || (value !== "off" && fallback);

export function resolveMediaRoute(baseUrl: string, model: ModelOption, kind: MediaKind): MediaRoute {
  const { id, label } = model;
  const match = catalogEntry(id);
  const known = match?.kind === kind ? match : undefined;
  const star = isStarChannel(baseUrl);
  const host = hostOf(baseUrl);
  const official = kind === "video" ? officialVideoProtocol(host) : undefined;
  const native = official ? officialVideoProfile(official, id) : undefined;
  const manual = sanitizeRouting(model.routing)?.[kind];
  const declared = model.declared?.[kind];
  const verified = model.verified?.[kind];
  const protocolOverride = SUPPORTED_MEDIA_PROTOCOLS.find(p => p === (manual?.protocol ?? verified?.protocol ?? declared?.protocol));
  const settings: MediaOverrides = { ...declared, ...verified, ...manual, protocol: protocolOverride };
  const source = manual?.protocol ? "手动设置" : native ? "官方视频目录"
    : verified?.protocol ? "调用成功" : known ? "内置目录" : "协议推断";
  const pending = (reason: string): MediaRoute => ({ settings, reason, source });
  if (star && kind === "video") return pending("此版本已停用 StarAI 生视频，请配置官方视频服务商");
  if (!identifyModel(baseUrl, model).uses.includes(kind)) return pending("未启用此用途");
  const endpoints = model.declared?.endpoints ?? [];
  if (!settings.protocol && star && !known && !endpoints.includes("openai-image")) {
    return pending("StarAI 暂无此模型的接口配置，请按服务商文档指定协议");
  }
  if (official && !baseUrl.toLowerCase().startsWith("https://")) return pending("官方视频接口需使用 HTTPS");
  const inferred = inferProtocol(baseUrl, id, kind);
  const preferChannel = /(^|\.)(siliconflow\.(cn|com)|minimax\.(cn|io)|minimaxi\.com|x\.ai)$/.test(host);
  const protocol = official ?? protocolOverride ?? (preferChannel ? inferred : null) ??
    (kind === "video" && endpoints.includes("openai-video") ? "openai-video" : null) ??
    known?.protocol ?? (kind === "video" && /^sora-2(?:-pro)?$/i.test(id) ? "openai-video" : inferred);
  if (!protocol) return pending("无法确定接口，请指定兼容协议");
  if (["ark-video", "kling-video", "dashscope-video", "pixverse-video", "vidu-video"].includes(protocol) && official !== protocol) {
    return pending("需要填写对应服务商的官方 API 地址");
  }
  if (official && !native && manual?.protocol !== official) {
    return pending("模型未收录，请核对官方模型 ID，或手动指定官方协议和能力");
  }
  const sora = protocol === "openai-video" && /^sora-2(?:-pro)?$/i.test(id);
  const base = native ? { ...unknownSpec(id, kind, protocol), ...native, transport: native.transport ?? "data-url" as const }
    : known && known.protocol === protocol ? known
    : unknownSpec(id, kind, protocol);
  const spec: NonNullable<MediaRoute["spec"]> = { ...base, protocol, id, label: label || base.label,
    transport: official ? base.transport ?? (official === "pixverse-video" ? "asset" : official === "kling-video" ? "base64" : "data-url")
      : settings.transport ?? base.transport ?? "data-url" };
  if (sora && /-pro$/i.test(id)) spec.resolutions = ["720p", "1792×1024"];
  if (settings.ratios) spec.ratios = settings.ratios;
  if (settings.resolutions) spec.resolutions = settings.resolutions;
  if (settings.sizes) spec.sizes = settings.sizes;
  if (settings.qualities) spec.qualities = settings.qualities;
  if (kind === "image") {
    if (protocol !== "grok-image") spec.resolutions = base.resolutions;
    if (protocol === "grok-image") spec.sizes = base.sizes;
    if (protocol !== "grok-image" && protocol !== "openai-gpt-image") spec.qualities = base.qualities;
    spec.maxN = settings.maxN ?? base.maxN;
    spec.editOnly = !enabled(settings.text, !base.editOnly);
    const refs = enabled(settings.references, Boolean(settings.maxImages || base.maxRefs));
    spec.maxRefs = enabled(settings.edit, refs) ? settings.maxImages ?? (base.maxRefs || 1) : 0;
    if (manual?.qualities && !["openai-gpt-image", "grok-image"].includes(protocol)) return pending("此协议不能指定图片质量");
    if (manual?.resolutions && protocol !== "grok-image") return pending("此协议不支持单独指定清晰度，请使用图片尺寸");
    if (manual?.sizes && protocol === "grok-image") return pending("此协议使用比例与清晰度，不接受指定尺寸");
    if (spec.editOnly && !spec.maxRefs) return pending("已关闭文生图和图片编辑，请至少启用一种");
    if (protocol === "silicon-image" && (spec.maxRefs > 3 || spec.maxN > 1)) return pending("硅基流动每次生成 1 张，最多 3 张参考图");
    if (spec.sizes.length && settings.sizes && !settings.ratios) { spec.ratios = []; spec.autoAspect = false; }
    if (spec.sizes.length && settings.ratios && settings.sizes) {
      if (settings.sizes.length !== settings.ratios.length) return pending("比例和尺寸需按顺序一一对应");
      spec.aspectSizes = Object.fromEntries(settings.ratios.map((ratio, i) => [ratio, spec.sizes[i]]));
    }
    if (settings.ratios && ["silicon-image", "openai-gpt-image"].includes(protocol) && spec.ratios.some(r => !Object.hasOwn(spec.aspectSizes, r))) {
      return pending("该协议按尺寸传参，请为每种比例配置对应尺寸");
    }
  } else {
    spec.textVideo = (!native || base.textVideo !== false) && enabled(settings.text, base.textVideo ?? !/(^|[-_/])i2v([-_]|$)/i.test(id));
    const acceptsFirst = !native || base.firstFrame !== false;
    const acceptsLast = protocol !== "openai-video" && (!native || base.firstLastFrames);
    if (native && !acceptsFirst && manual?.first === "on") return pending("官方接口未声明此模型支持首帧");
    if (!acceptsLast && (manual?.last === "on" || manual?.pair === "on")) {
      return pending(protocol === "openai-video" ? "OpenAI 兼容视频仅支持单张本地首帧文件" : "官方接口未声明此模型支持尾帧");
    }
    spec.firstFrame = acceptsFirst && enabled(settings.first, base.firstFrame ?? (sora || (!official && base.maxRefs > 0)));
    spec.firstLastFrames = acceptsLast && enabled(settings.last, base.firstLastFrames);
    if (manual?.pair === "on" && (!spec.firstFrame || !spec.firstLastFrames)) return pending("联合控制需要同时启用首帧、尾帧");
    spec.pairedFrames = spec.firstFrame && spec.firstLastFrames && enabled(settings.pair, true);
    spec.maxRefs = spec.pairedFrames ? 2 : spec.firstFrame || spec.firstLastFrames ? 1 : 0;
    spec.supportsEdit = enabled(settings.edit, base.supportsEdit);
    if (spec.supportsEdit && protocol !== "xai-video") return pending("当前协议没有视频编辑接口");
    const min = Math.max(native ? base.duration?.min ?? 1 : 1, settings.minSeconds ?? base.duration?.min ?? 1);
    const max = Math.min(native ? base.duration?.max ?? Infinity : Infinity, settings.maxSeconds ?? base.duration?.max ?? 15);
    if (min > max) return pending("最短时长不能超过最长时长");
    const defaultSeconds = base.duration?.default ?? 5;
    spec.duration = { min, max, default: Math.min(max, Math.max(min, defaultSeconds)) };
    if (spec.durations) {
      spec.durations = spec.durations.filter(seconds => seconds >= min && seconds <= max);
      if (!spec.durations.length) return pending("设定范围内没有兼容接口支持的时长（4、8 或 12 秒）");
      spec.duration = { min: spec.durations[0], max: spec.durations.at(-1)!, default: spec.durations[0] };
    }
    if (protocol === "openai-video" && spec.transport !== "file") {
      return pending("OpenAI 兼容视频仅支持单张本地首帧文件");
    }
    if (protocol === "openai-video" && (spec.ratios.some(ratio => !["16:9", "9:16"].includes(ratio)) ||
        spec.resolutions.some(resolution => !["720p", "1792×1024"].includes(resolution)))) {
      return pending("该协议支持 16:9、9:16，尺寸档位为 720p 或 1792×1024（依模型而定）");
    }
    const acceptsReferences = protocol !== "silicon-video" && protocol !== "openai-video" && (!native || !!base.referenceVideo);
    if (!acceptsReferences && manual?.references === "on") return pending("此协议只接受参考帧，不能传普通参考图");
    if (acceptsReferences && enabled(settings.references, Boolean(settings.maxImages || base.referenceVideo))) {
      spec.referenceVideo = {
        maxImages: native ? Math.min(settings.maxImages ?? Infinity, base.referenceVideo!.maxImages)
          : settings.maxImages ?? base.referenceVideo?.maxImages ?? 1,
        resolutions: settings.resolutions ?? base.referenceVideo?.resolutions ?? spec.resolutions,
        duration: settings.minSeconds || settings.maxSeconds ? spec.duration : base.referenceVideo?.duration ?? spec.duration,
      };
    } else delete spec.referenceVideo;
    if ((spec.maxRefs || spec.referenceVideo) && spec.transport === "url") {
      return pending("此模型只接受图片链接，当前版本仅提供本机图片");
    }
    if (spec.requiresFirstForLast && (!spec.firstFrame || !spec.pairedFrames)) {
      spec.firstLastFrames = false;
      spec.maxRefs = spec.firstFrame ? 1 : 0;
    }
    if (!spec.textVideo && !spec.maxRefs && !spec.referenceVideo) return pending("请至少启用一种视频生成方式");
  }
  const supportedTransport = kind === "video" ? ["data-url", "base64", ...(protocol === "pixverse-video" ? ["asset"] : []), ...(protocol === "openai-video" ? ["file"] : [])] : ["data-url", "base64"];
  if ((spec.maxRefs || spec.referenceVideo) && spec.transport && !supportedTransport.includes(spec.transport)) {
    return pending(`当前素材需要${TRANSPORT_NAMES[spec.transport]}，本阶段尚未提供对应输入`);
  }
  return { settings, source, spec };
}

export function frameError(spec: Pick<MediaModelOption, "firstFrame" | "firstLastFrames" | "pairedFrames" | "textVideo" | "requiresFirstForLast">,
  first: boolean, last: boolean, refs: number) {
  if (refs && (first || last)) return "普通参考图与首尾帧不能同时使用。";
  if (!first && !last && !refs && spec.textVideo === false) return "该模型需要图片，请先添加参考素材。";
  if (first && spec.firstFrame === false) return "当前模型不支持首帧。";
  if (last && !spec.firstLastFrames) return "当前模型不支持尾帧。";
  if (last && !first && spec.requiresFirstForLast) return "使用尾帧时还需添加首帧。";
  if (first && last && !spec.pairedFrames) return "当前模型不能同时使用首帧和尾帧。";
}
