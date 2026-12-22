import { officialVideoProtocol, VIDEO_SERVICES } from "@/lib/official-video-catalog";

export type MediaKind = "image" | "video";

export type MediaProtocol =
  | "openai-gpt-image"
  | "grok-image"
  | "silicon-image"
  | "xai-video"
  | "silicon-video"
  | "openai-video"
  | "ark-video"
  | "kling-video"
  | "dashscope-video"
  | "pixverse-video"
  | "vidu-video"
  | "minimax-image"
  | "minimax-video";

export interface MediaDurationRange {
  min: number;
  max: number;
  default: number;
}

export interface MediaReferenceVideoCapability {
  maxImages: number;
  duration?: MediaDurationRange;
  resolutions: string[];
}

/**
 * Capabilities for a media model. The list mirrors the media catalogs and
 * public API docs for the services that Lume can currently call directly.
 * Unknown media models still get sane defaults based on their provider.
 */
export interface MediaModelSpec {
  id: string;
  label: string;
  kind: MediaKind;
  protocol: MediaProtocol | null;
  ratios: string[];
  sizes: string[];
  aspectSizes: Record<string, string>;
  qualities: string[];
  resolutions: string[];
  duration?: MediaDurationRange;
  durations?: number[];
  maxN: number;
  maxRefs: number;
  editOnly: boolean;
  /** Up to two references can be addressed as first/last frames. */
  firstLastFrames: boolean;
  firstFrame?: boolean;
  pairedFrames?: boolean;
  requiresFirstForLast?: boolean;
  maxVideoImageBytes?: number;
  maxVideoRequestBytes?: number;
  textVideo?: boolean;
  transport?: import("@/lib/types").MediaTransport;
  /** The provider supports editing an existing video. */
  supportsEdit: boolean;
  /** The provider accepts an auto/default aspect ratio (and may follow an input image). */
  autoAspect: boolean;
  /** Reference-to-video: guide a new video without locking the first frame. */
  referenceVideo?: MediaReferenceVideoCapability;
}

const GPT_RATIOS = ["1:1", "3:2", "2:3"];
const GPT_SIZES = ["1024x1024", "1536x1024", "1024x1536"];
const GPT_ASPECT_SIZES = {
  "1:1": "1024x1024",
  "3:2": "1536x1024",
  "2:3": "1024x1536",
};
const GROK_IMAGE_RATIOS = [
  "1:1",
  "3:4",
  "4:3",
  "9:16",
  "16:9",
  "2:3",
  "3:2",
];
const GROK_IMAGE_2_RATIOS = [...GROK_IMAGE_RATIOS, "21:9", "5:2"];

const QWEN_IMAGE_SIZES = [
  "1328x1328",
  "1664x928",
  "928x1664",
  "1472x1140",
  "1140x1472",
  "1584x1056",
  "1056x1584",
];
const QWEN_IMAGE_RATIOS = ["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3"];
const QWEN_IMAGE_ASPECT_SIZES = {
  "1:1": "1328x1328",
  "16:9": "1664x928",
  "9:16": "928x1664",
  "4:3": "1472x1140",
  "3:4": "1140x1472",
  "3:2": "1584x1056",
  "2:3": "1056x1584",
};
const MOSS_IMAGE_SIZES = [
  "1024x1024",
  "1216x832",
  "832x1216",
  "1152x896",
  "896x1152",
  "1344x768",
  "768x1344",
  "1568x672",
];
const MOSS_IMAGE_RATIOS = ["1:1", "3:2", "2:3", "4:3", "3:4", "16:9", "9:16", "21:9"];
const MOSS_IMAGE_ASPECT_SIZES = {
  "1:1": "1024x1024",
  "3:2": "1216x832",
  "2:3": "832x1216",
  "4:3": "1152x896",
  "3:4": "896x1152",
  "16:9": "1344x768",
  "9:16": "768x1344",
  "21:9": "1568x672",
};
const KOLORS_SIZES = ["1024x1024", "960x1280", "768x1024", "720x1440", "720x1280"];
const KOLORS_RATIOS = ["1:1", "3:4", "3:4", "1:2", "9:16"];
const KOLORS_ASPECT_SIZES = {
  "1:1": "1024x1024",
  "3:4": "768x1024",
  "1:2": "720x1440",
  "9:16": "720x1280",
};
const VIDEO_ASPECT_RATIOS = ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9"];
const GROK_VIDEO_RATIOS = [
  "16:9",
  "9:16",
  "1:1",
  "4:3",
  "3:4",
  "3:2",
  "2:3",
  "21:9",
  "5:2",
];

function image(
  id: string,
  label: string,
  protocol: MediaProtocol | null,
  options: Partial<MediaModelSpec> = {},
): MediaModelSpec {
  return {
    id,
    label,
    kind: "image",
    protocol,
    ratios: [],
    sizes: [],
    aspectSizes: {},
    qualities: [],
    resolutions: [],
    maxN: 1,
    maxRefs: 0,
    editOnly: false,
    firstLastFrames: false,
    supportsEdit: false,
    autoAspect: false,
    ...options,
  };
}

function video(
  id: string,
  label: string,
  protocol: MediaProtocol | null,
  options: Partial<MediaModelSpec> = {},
): MediaModelSpec {
  return {
    id,
    label,
    kind: "video",
    protocol,
    ratios: VIDEO_ASPECT_RATIOS,
    sizes: [],
    aspectSizes: {},
    qualities: [],
    resolutions: [],
    duration: { min: 5, max: 15, default: 5 },
    maxN: 1,
    maxRefs: 1,
    editOnly: false,
    firstLastFrames: false,
    supportsEdit: false,
    autoAspect: false,
    ...options,
  };
}

const MEDIA_MODELS: MediaModelSpec[] = [
  // OpenAI-compatible GPT Image models (also used by the user's relay).
  ...["gpt-image-2", "gpt-image-2.5", "gpt-image-2.5-flare", "gpt-image-2.5-sunburst", "gpt-image-2.6", "gpt-image-2.6-sunburst"].map(
    (id) =>
      image(id, id, "openai-gpt-image", {
        ratios: GPT_RATIOS,
        sizes: GPT_SIZES,
        aspectSizes: GPT_ASPECT_SIZES,
        qualities: ["low", "medium", "high"],
        maxN: 4,
        maxRefs: 16,
        autoAspect: true,
      }),
  ),

  // xAI / Grok Imagine image models.
  image("grok-imagine", "Grok Imagine Image", "grok-image", {
    ratios: GROK_IMAGE_RATIOS,
    qualities: ["auto", "low", "medium"],
    resolutions: ["1k", "2k"],
    maxN: 4,
    autoAspect: true,
  }),
  image("grok-imagine-image", "Grok Imagine Image", "grok-image", {
    ratios: GROK_IMAGE_RATIOS,
    maxN: 4,
    autoAspect: true,
  }),
  image("grok-imagine-image-2.0", "Grok Imagine Image 2.0", "grok-image", {
    ratios: GROK_IMAGE_2_RATIOS,
    qualities: ["auto", "low", "medium"],
    resolutions: ["1k", "2k"],
    maxN: 4,
    maxRefs: 5,
    autoAspect: true,
  }),
  image("grok-imagine-image-quality", "Grok Imagine Image Quality", "grok-image", {
    ratios: GROK_IMAGE_RATIOS,
    resolutions: ["1k", "2k"],
    maxN: 4,
    autoAspect: true,
  }),

  // xAI video.
  video("grok-imagine-video", "Grok Imagine Video", "xai-video", {
    ratios: GROK_VIDEO_RATIOS,
    resolutions: ["720p", "480p"],
    duration: { min: 1, max: 15, default: 8 },
    maxRefs: 1,
    supportsEdit: true,
    referenceVideo: {
      maxImages: 7,
      duration: { min: 1, max: 10, default: 8 },
      resolutions: ["720p", "480p"],
    },
  }),
  video("grok-imagine-video-1.5", "Grok Imagine Video 1.5", "xai-video", {
    ratios: GROK_VIDEO_RATIOS,
    resolutions: ["720p", "480p", "1080p"],
    duration: { min: 1, max: 15, default: 8 },
    maxRefs: 2,
    firstLastFrames: true,
    referenceVideo: {
      maxImages: 14,
      duration: { min: 1, max: 15, default: 8 },
      resolutions: ["720p", "480p"],
    },
  }),

  // SiliconFlow image models.
  image("Qwen/Qwen-Image", "Qwen Image", "silicon-image", {
    ratios: QWEN_IMAGE_RATIOS,
    sizes: QWEN_IMAGE_SIZES,
    aspectSizes: QWEN_IMAGE_ASPECT_SIZES,
    maxN: 1,
  }),
  image("Qwen/Qwen-Image-Edit-2509", "Qwen Image Edit 2509", "silicon-image", {
    maxRefs: 3,
    editOnly: true,
    autoAspect: true,
  }),
  image("Qwen/Qwen-Image-Edit", "Qwen Image Edit", "silicon-image", {
    maxRefs: 1,
    editOnly: true,
    autoAspect: true,
  }),
  image("OpenMOSS-Team/MOSS-Image", "MOSS Image", "silicon-image", {
    ratios: MOSS_IMAGE_RATIOS,
    sizes: MOSS_IMAGE_SIZES,
    aspectSizes: MOSS_IMAGE_ASPECT_SIZES,
    maxN: 1,
  }),
  image("Tongyi-MAI/Z-Image-Turbo", "Z-Image Turbo", "silicon-image", {
    ratios: ["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3"],
    sizes: QWEN_IMAGE_SIZES,
    aspectSizes: QWEN_IMAGE_ASPECT_SIZES,
  }),
  image("Tongyi-MAI/Z-Image", "Z-Image", "silicon-image", {
    ratios: ["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3"],
    sizes: QWEN_IMAGE_SIZES,
    aspectSizes: QWEN_IMAGE_ASPECT_SIZES,
  }),
  image("Kwai-Kolors/Kolors", "Kolors", "silicon-image", {
    ratios: KOLORS_RATIOS,
    sizes: KOLORS_SIZES,
    aspectSizes: KOLORS_ASPECT_SIZES,
  }),

  // SiliconFlow video. MiniMax-H3 supports first/last frames through images[].
  video("MiniMaxAI/MiniMax-H3", "MiniMax H3", "silicon-video", {
    ratios: ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9"],
    resolutions: ["768p", "480p"],
    duration: { min: 5, max: 15, default: 5 },
    maxRefs: 2,
    firstLastFrames: true,
  }),

  // Official MiniMax H3 media models. The official /v1/models endpoint only
  // returns language models, so Lume also supplies these IDs during discovery.
  image("MiniMax-H3-Image", "MiniMax H3 Image", "minimax-image", {
    ratios: ["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3"],
    sizes: [
      "2048x2048",
      "2720x1536",
      "1536x2720",
      "2368x1760",
      "1760x2368",
      "2508x1672",
      "1672x2508",
    ],
    maxN: 10,
    maxRefs: 16,
    autoAspect: true,
  }),
  image("MiniMax-H3-Image-Highspeed", "MiniMax H3 Image Highspeed", "minimax-image", {
    ratios: ["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3"],
    sizes: [
      "2048x2048",
      "2720x1536",
      "1536x2720",
      "2368x1760",
      "1760x2368",
      "2508x1672",
      "1672x2508",
    ],
    maxN: 10,
    maxRefs: 16,
    autoAspect: true,
  }),
  video("MiniMax-H3", "MiniMax H3", "minimax-video", {
    ratios: VIDEO_ASPECT_RATIOS,
    resolutions: ["768P", "2K"],
    duration: { min: 4, max: 15, default: 5 },
    maxRefs: 2,
    firstLastFrames: true,
    maxVideoImageBytes: 30_000_000,
    maxVideoRequestBytes: 64_000_000,
    referenceVideo: {
      maxImages: 9,
      resolutions: ["768P", "2K"],
    },
  }),
  video("MiniMax-H3-Highspeed", "MiniMax H3 Highspeed", "minimax-video", {
    ratios: VIDEO_ASPECT_RATIOS,
    resolutions: ["768P", "480P"],
    duration: { min: 4, max: 15, default: 5 },
    maxRefs: 2,
    firstLastFrames: true,
    maxVideoImageBytes: 30_000_000,
    maxVideoRequestBytes: 64_000_000,
    referenceVideo: {
      maxImages: 9,
      resolutions: ["768P", "480P"],
    },
  }),
  video("MiniMax-H3-Lite", "MiniMax H3 Lite", "minimax-video", {
    ratios: VIDEO_ASPECT_RATIOS,
    resolutions: ["768P", "480P"],
    duration: { min: 4, max: 15, default: 5 },
    maxRefs: 2,
    firstLastFrames: true,
    maxVideoImageBytes: 30_000_000,
    maxVideoRequestBytes: 64_000_000,
    referenceVideo: {
      maxImages: 9,
      resolutions: ["768P", "480P"],
    },
  }),
  video("MiniMax-H3-Max", "MiniMax H3 Max", "minimax-video", {
    ratios: VIDEO_ASPECT_RATIOS,
    resolutions: ["768P", "480P", "1080P"],
    duration: { min: 5, max: 15, default: 5 },
    maxRefs: 2,
    firstLastFrames: true,
    maxVideoImageBytes: 30_000_000,
    maxVideoRequestBytes: 64_000_000,
    referenceVideo: {
      maxImages: 9,
      resolutions: ["768P", "480P", "1080P"],
    },
  }),

  // Wan / Seedream models are also exposed by some OpenAI-compatible relays
  // or SiliconFlow; the SiliconFlow model IDs are kept here for completeness.
  video("Wan-AI/Wan2.2-T2V-A14B", "Wan 2.2 T2V", "silicon-video", {
    ratios: ["16:9", "9:16", "1:1"],
    duration: { min: 5, max: 10, default: 5 },
    maxRefs: 0,
  }),
  video("Wan-AI/Wan2.2-I2V-A14B", "Wan 2.2 I2V", "silicon-video", {
    ratios: ["16:9", "9:16", "1:1"],
    duration: { min: 5, max: 10, default: 5 },
    maxRefs: 1,
  }),
];

const MEDIA_BY_ID = new Map(MEDIA_MODELS.map(spec => [spec.id.toLowerCase(), spec]));

/** Normalize only the lookup key. Never rewrite a provider's wire ID. */
export function lookupId(id: string): string {
  return id.normalize("NFKC").toLowerCase().trim()
    .replace(/(?:\s*(?:\([^()]*\)|\[[^\]]*\]|【[^】]*】))+$/u, "")
    .replace(/^(?:\[[^\]]*\]|【[^】]*】)\s*/u, "").trim();
}

export function catalogEntry(id: string) {
  const key = lookupId(id);
  return MEDIA_BY_ID.get(key) ?? MEDIA_BY_ID.get(key.split("/").pop()?.split(":")[0] ?? "")
    ?? MEDIA_BY_ID.get(key.split(":").pop() ?? "");
}

export function inferUse(id: string): import("@/lib/types").ModelUse | undefined {
  const known = catalogEntry(id);
  if (known) return known.kind;
  const name = (lookupId(id).split("/").pop() ?? "").replaceAll(":", "-");
  const token = (pattern: RegExp) => pattern.test(name);
  if (token(/sensevoice|xingchenasr|whisper|cosyvoice|tts[d]?[-_]?v?\d/)) return "audio";
  if (token(/(?:^|[-_. ])(?:asr|tts[d]?|whisper|cosyvoice|sensevoice|audio|speech)(?:$|[-_. 0-9])/)) return "audio";
  if (token(/(?:^|[-_. ])(?:embedding[s]?|rerank(?:er)?|ocr|moderation|bge)(?:$|[-_. 0-9])/)) return "other";
  if (token(/(?:^|[-_. ])(?:gpt-image|qwen-image|minimax-h3-image|seedream)(?:$|[-_. 0-9])/)) return "image";
  if (token(/(?:^|[-_. ])(?:video[s]?|t2v|i2v|r2v|seedance|kling|vidu|viduq|happywan|veo|sora|hailuo|wan[x]?)(?:$|[-_. 0-9])/)) return "video";
  if (token(/(?:^|[-_. ])(?:image[s]?|img|imagine|t2i|seedream|flux|dall-e|kolors|imagen|midjourney)(?:$|[-_. 0-9])/)) return "image";
  if (token(/(?:^|[-_. ])minimax-h3(?:$|[-_. ])/)) return "video";
  if (token(/(?:^|[-_. ])(?:gpt|o[134]|chat|deepseek|claude|gemini|gemma|grok|qwen|llama|kimi|glm|mistral|mixtral|minimax-m|doubao|ernie|yi|reasoner|instruct|command|chatglm|qvq|llava|internvl|hunyuan|baichuan|mimo|step)(?:$|[-_. 0-9])/)) return "chat";
  return undefined;
}

function domainMatches(host: string, domain: string) {
  return host === domain || host.endsWith(`.${domain}`);
}

export function hostOf(baseUrl: string): string {
  try {
    return new URL(baseUrl.includes("://") ? baseUrl : `https://${baseUrl}`).hostname.toLowerCase();
  } catch {
    return "";
  }
}

const MINIMAX_OFFICIAL_MEDIA_MODELS = [
  "MiniMax-H3",
  "MiniMax-H3-Highspeed",
  "MiniMax-H3-Lite",
  "MiniMax-H3-Max",
  "MiniMax-H3-Image-Highspeed",
  "MiniMax-H3-Image",
];

/**
 * The official MiniMax /models endpoint lists language models only. Add the
 * H3 image/video models we support when discovering models for that provider.
 */
export function additionalProviderModels(baseUrl: string): {
  models: string[];
  notice?: string;
} {
  const host = hostOf(baseUrl);
  const isMinimax =
    domainMatches(host, "minimax.cn") ||
    domainMatches(host, "minimaxi.com") ||
    domainMatches(host, "minimax.io");
  if (!isMinimax) {
    const service = VIDEO_SERVICES.find(item => item.protocol === officialVideoProtocol(host));
    return service ? { models: [...service.models], notice: "已补充 Lume 支持的官方视频模型。" } : { models: [] };
  }
  return {
    models: [...MINIMAX_OFFICIAL_MEDIA_MODELS],
    notice: "MiniMax 官方模型列表只返回语言模型，已自动补充 H3 图片/视频型号。",
  };
}

export function inferProtocol(
  baseUrl: string,
  id: string,
  kind: MediaKind,
): MediaProtocol | null {
  const host = hostOf(baseUrl);
  const lower = id.toLowerCase();
  const official = kind === "video" ? officialVideoProtocol(host) : undefined;
  if (official) return official;

  if (domainMatches(host, "siliconflow.cn") || domainMatches(host, "siliconflow.com")) {
    return kind === "image" ? "silicon-image" : "silicon-video";
  }
  if (host === "api.x.ai" || host.endsWith(".x.ai") || host === "aixlau.me" || host.endsWith(".aixlau.me")) {
    if (kind === "video") return "xai-video";
    if (lower.includes("grok")) return "grok-image";
    if (lower.includes("gpt-image")) return "openai-gpt-image";
  }
  if (domainMatches(host, "minimax.cn") || domainMatches(host, "minimaxi.com") || domainMatches(host, "minimax.io")) {
    return kind === "image" ? "minimax-image" : "minimax-video";
  }
  if (host === "api.openai.com") {
    return kind === "image" ? "openai-gpt-image" : null;
  }
  if (domainMatches(host, "openai.com")) {
    return kind === "image" ? "openai-gpt-image" : null;
  }
  if (kind === "image") {
    // Most self-hosted chat relays that expose image models speak the
    // OpenAI-compatible Images wire. Capabilities will still be limited by
    // the model catalog below.
    return "openai-gpt-image";
  }
  return null;
}

export function unknownSpec(
  id: string,
  kind: MediaKind,
  protocol: MediaProtocol | null,
): MediaModelSpec {
  if (kind === "video") {
    if (protocol === "openai-video") {
      return video(id, id, protocol, {
        ratios: ["16:9", "9:16"], resolutions: ["720p"], maxRefs: 0, transport: "file",
        duration: { min: 4, max: 12, default: 4 }, durations: [4, 8, 12],
      });
    }
    return video(id, id, protocol, {
      maxRefs: protocol === "silicon-video" || protocol === "xai-video" ? 2 : 1,
      firstLastFrames: protocol === "silicon-video" || protocol === "xai-video",
      duration: { min: 5, max: 15, default: 5 },
      resolutions: protocol === "silicon-video" ? ["480p", "768p"] : [],
    });
  }
  const bySize = protocol === "openai-gpt-image" || protocol === "silicon-image";
  return image(id, id, protocol, {
    ratios: bySize ? [] : ["1:1", "16:9", "9:16", "4:3", "3:4"],
    maxN: 1,
    maxRefs: protocol === "openai-gpt-image" ? 16 : 1,
    autoAspect: protocol === "openai-gpt-image" || protocol === "grok-image",
  });
}

/** Protocols the server can currently execute. */
export const SUPPORTED_MEDIA_PROTOCOLS: MediaProtocol[] = [
  "openai-gpt-image",
  "grok-image",
  "silicon-image",
  "silicon-video",
  "xai-video",
  "minimax-image",
  "minimax-video",
  "openai-video",
  "ark-video",
  "kling-video",
  "dashscope-video",
  "pixverse-video",
  "vidu-video",
];
