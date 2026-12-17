export type MediaKind = "image" | "video";

export type MediaProtocol =
  | "openai-gpt-image"
  | "grok-image"
  | "silicon-image"
  | "xai-video"
  | "silicon-video"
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
  maxN: number;
  maxRefs: number;
  editOnly: boolean;
  /** Up to two references can be addressed as first/last frames. */
  firstLastFrames: boolean;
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
    referenceVideo: {
      maxImages: 9,
      resolutions: ["768P", "480P"],
    },
  }),
  video("MiniMax-H3-Max", "MiniMax H3 Max", "minimax-video", {
    ratios: VIDEO_ASPECT_RATIOS,
    resolutions: ["768P", "480P"],
    duration: { min: 5, max: 15, default: 5 },
    maxRefs: 2,
    firstLastFrames: true,
    referenceVideo: {
      maxImages: 9,
      resolutions: ["768P", "480P"],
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

const MEDIA_BY_ID = new Map(MEDIA_MODELS.map((spec) => [spec.id, spec]));

const VIDEO_ID_PATTERN =
  /(?:^|[/_.-])(video|videos|t2v|i2v|seedance)(?:[/_.-]|$)|grok-imagine-video|minimax-h3$|minimaxai\/minimax-h3/i;
const IMAGE_ID_PATTERN =
  /(?:^|[/_.-])(image|images|img|imagine|t2i|seedream|flux|dall-e|kolors)(?:[/_.-]|$)|gpt-image|qwen-image|moss-image|z-image|grok-imagine(?:$|-image)/i;

/** IDs that are known media models, or clearly named as one. */
export function classifyModelKind(id: string): "chat" | MediaKind {
  const known = MEDIA_BY_ID.get(id);
  if (known) return known.kind;
  if (VIDEO_ID_PATTERN.test(id)) return "video";
  if (IMAGE_ID_PATTERN.test(id)) return "image";
  return "chat";
}

export function isChatModel(id: string): boolean {
  if (classifyModelKind(id) !== "chat") return false;
  const lower = id.toLowerCase();
  return !(
    lower.includes("asr") ||
    lower.includes("tts") ||
    lower.includes("ttsd") ||
    lower.includes("embedding") ||
    lower.includes("rerank") ||
    lower.includes("sensevoice") ||
    lower.includes("whisper") ||
    lower.includes("cosyvoice") ||
    lower.includes("ocr")
  );
}

function hostOf(baseUrl: string): string {
  try {
    return new URL(baseUrl).hostname.toLowerCase();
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
    host.endsWith("minimax.cn") ||
    host.endsWith("minimaxi.com") ||
    host.endsWith("minimax.io");
  if (!isMinimax) return { models: [] };
  return {
    models: [...MINIMAX_OFFICIAL_MEDIA_MODELS],
    notice: "MiniMax 官方模型列表只返回语言模型，已自动补充 H3 图片/视频型号。",
  };
}

function inferProtocol(
  baseUrl: string,
  id: string,
  kind: MediaKind,
): MediaProtocol | null {
  const host = hostOf(baseUrl);
  const lower = id.toLowerCase();

  if (host.endsWith("siliconflow.cn") || host.endsWith("siliconflow.com")) {
    return kind === "image" ? "silicon-image" : "silicon-video";
  }
  if (host === "api.x.ai" || host.endsWith(".x.ai") || host === "aixlau.me" || host.endsWith(".aixlau.me")) {
    if (kind === "video") return "xai-video";
    if (lower.includes("grok")) return "grok-image";
    if (lower.includes("gpt-image")) return "openai-gpt-image";
  }
  if (host.endsWith("minimax.cn") || host.endsWith("minimaxi.com") || host.endsWith("minimax.io")) {
    return kind === "image" ? "minimax-image" : "minimax-video";
  }
  if (host === "api.openai.com") {
    return kind === "image" ? "openai-gpt-image" : null;
  }
  if (host.endsWith("openai.com")) {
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

function unknownSpec(
  id: string,
  kind: MediaKind,
  protocol: MediaProtocol | null,
): MediaModelSpec {
  if (kind === "video") {
    return video(id, id, protocol, {
      maxRefs: protocol === "silicon-video" || protocol === "xai-video" ? 2 : 1,
      firstLastFrames: protocol === "silicon-video" || protocol === "xai-video",
      duration: { min: 5, max: 15, default: 5 },
      resolutions: protocol === "silicon-video" ? ["480p", "768p"] : [],
    });
  }
  return image(id, id, protocol, {
    ratios: ["1:1", "16:9", "9:16", "4:3", "3:4"],
    maxN: 1,
    maxRefs: protocol === "openai-gpt-image" ? 16 : 1,
    autoAspect: protocol === "openai-gpt-image" || protocol === "grok-image",
  });
}

/**
 * Resolve the media capability record for a model on a given provider.
 * Returns null for chat models or video models with no known protocol.
 */
export function getMediaModelSpec(
  baseUrl: string,
  id: string,
): MediaModelSpec | null {
  const kind = classifyModelKind(id);
  if (kind === "chat") return null;
  const known = MEDIA_BY_ID.get(id);
  if (known) {
    return {
      ...known,
      protocol: known.protocol ?? inferProtocol(baseUrl, id, kind),
    };
  }
  const protocol = inferProtocol(baseUrl, id, kind);
  if (!protocol) return null;
  return unknownSpec(id, kind, protocol);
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
];
