import type { MediaModelSpec } from "@/lib/media-catalog";

export const VIDEO_SERVICES = [
  { protocol: "minimax-video", name: "MiniMax（海螺）", baseUrl: "https://api.minimaxi.com/v1", models: ["MiniMax-H3", "MiniMax-H3-Highspeed", "MiniMax-H3-Lite", "MiniMax-H3-Max"] },
  { protocol: "ark-video", name: "火山方舟（Seedance）", baseUrl: "https://ark.cn-beijing.volces.com/api/v3", models: ["doubao-seedance-2-6-261215", "doubao-seedance-2-5-260628", "doubao-seedance-2-0-260128"] },
  { protocol: "kling-video", name: "可灵 AI", baseUrl: "https://api-beijing.klingai.com", models: ["kling-4.0", "kling-4.0-flash", "kling-3.0", "kling-3.0-omni", "kling-v2-5-turbo"] },
  { protocol: "dashscope-video", name: "阿里云百炼（通义万相）", baseUrl: "https://dashscope.aliyuncs.com", models: ["wan3.0-video", "wan3.0-video-prime", "wan2.7-i2v"] },
  { protocol: "pixverse-video", name: "PixVerse", baseUrl: "https://app-api.pixverse.ai", models: ["v7", "v6", "c1"] },
  { protocol: "vidu-video", name: "Vidu", baseUrl: "https://api.vidu.cn", models: ["viduq3-turbo", "viduq3", "vidu2.0"] },
] as const;

export type OfficialVideoProtocol = Exclude<(typeof VIDEO_SERVICES)[number]["protocol"], "minimax-video">;

const HOSTS: Record<OfficialVideoProtocol, readonly string[]> = {
  "ark-video": ["ark.cn-beijing.volces.com", "ark.cn-shanghai.volces.com", "ark.ap-southeast.bytepluses.com"],
  "kling-video": ["api-beijing.klingai.com", "api-singapore.klingai.com", "api.klingai.com"],
  "dashscope-video": ["dashscope.aliyuncs.com", "dashscope-intl.aliyuncs.com", "dashscope-us.aliyuncs.com"],
  "pixverse-video": ["app-api.pixverse.ai"],
  "vidu-video": ["api.vidu.cn", "api.vidu.com"],
};

export function officialVideoProtocol(host: string): OfficialVideoProtocol | undefined {
  return (Object.keys(HOSTS) as OfficialVideoProtocol[]).find(protocol => HOSTS[protocol].includes(host));
}

type Profile = Partial<MediaModelSpec> & { label: string };

export function officialVideoProfile(protocol: OfficialVideoProtocol, id: string): Profile | undefined {
  const key = id.toLowerCase();
  const range = (min: number, max: number, value = 5) => ({ min, max, default: value });
  const ratio = ["16:9", "9:16", "1:1", "4:3", "3:4"];
  const frames = { maxRefs: 2, firstFrame: true, firstLastFrames: true, requiresFirstForLast: true };
  if (protocol === "ark-video") {
    const m = /^doubao-seedance-(2-0|2-5|2-6)(-flash|-fast)?(?:-\d{6})?$/.exec(key);
    if (!m || (m[1] === "2-6" && m[2]) || (m[1] === "2-5" && m[2] === "-fast") || (m[1] === "2-0" && m[2] === "-flash")) return;
    const version = m[1].replace("-", ".");
    const resolutions = m[1] === "2-0" ? ["720p", "480p", ...(m[2] === "-fast" ? [] : ["1080p", "4k"])] : m[2] === "-flash" ? ["720p", "480p"]
      : ["720p", ...(m[1] === "2-5" ? ["480p"] : []), "1080p", "4k"];
    const duration = range(4, m[1] === "2-0" ? 15 : 30);
    return { label: `Seedance ${version}${m[2] ? " " + m[2].slice(1) : ""}`, ...frames, duration,
      ratios: [...ratio, "21:9", "adaptive"], resolutions,
      referenceVideo: { maxImages: m[1] === "2-0" ? 9 : m[2] === "-flash" ? 10 : 30, resolutions },
      maxVideoImageBytes: 29 * 1024 * 1024, maxVideoRequestBytes: 64_000_000,
    };
  }
  if (protocol === "dashscope-video") {
    const resolutions = ["720P", "480P", "1080P"];
    if (/^wan3\.0-video(?:-prime)?$/.test(key)) {
      return { label: key, ...frames, ratios: [...ratio, "adaptive"], resolutions, duration: range(2, 30),
        referenceVideo: { maxImages: 10, resolutions }, maxVideoImageBytes: 19 * 1024 * 1024 };
    }
    if (/^wan2\.7-i2v(?:-\d{4}-\d{2}-\d{2})?$/.test(key)) {
      return { label: key, ...frames, textVideo: false, resolutions, ratios: [], duration: range(2, 15),
        maxVideoImageBytes: 19 * 1024 * 1024 };
    }
    return;
  }
  if (protocol === "pixverse-video") {
    if (!["v7", "v6-max", "v6", "c1"].includes(key)) return;
    const v7 = key === "v7";
    const resolutions = v7 ? ["720p", "480p", "1080p", "2k"] : ["720p", "360p", "540p", "1080p"];
    return { label: `PixVerse ${key.toUpperCase()}`, ...(v7 || key === "v6-max" ? { firstFrame: true, maxRefs: 1 } : frames),
      transport: "asset", ratios: [...ratio, "2:3", "3:2", "21:9"], resolutions,
      duration: range(v7 ? 3 : 1, v7 ? 60 : 15), maxVideoImageBytes: 20_000_000,
      ...(v7 || key === "v6" || key === "c1" ? { referenceVideo: { maxImages: v7 ? 30 : 7, resolutions } } : {}),
    };
  }
  if (protocol === "kling-video") {
    if (key === "kling-4.0" || key === "kling-4.0-flash") {
      const flash = key.endsWith("flash");
      const resolutions = flash ? ["720p"] : ["1080p", "720p", "4k"];
      return { label: flash ? "可灵 4.0 Flash" : "可灵 4.0", ...(flash ? { firstFrame: true, maxRefs: 1 } : frames),
        transport: "base64", ratios: [...ratio, "21:9", "adaptive"], resolutions,
        duration: range(3, flash ? 20 : 30), referenceVideo: { maxImages: 10, resolutions }, maxVideoImageBytes: 30_000_000 };
    }
    if (key === "kling-3.0" || key === "kling-3.0-omni") {
      const resolutions = ["720p", "1080p", "4k"];
      return { label: key, ...frames, transport: "base64", ratios: [...ratio, "21:9"], resolutions, duration: range(3, 15),
        ...(key.endsWith("omni") ? { referenceVideo: { maxImages: 10, resolutions } } : {}), maxVideoImageBytes: 29_000_000 };
    }
    if (key !== "kling-v2-5-turbo") return;
    return { label: key, ...frames, transport: "base64", ratios: ["16:9", "9:16", "1:1"],
      duration: range(5, 10), durations: [5, 10],
      maxVideoImageBytes: 10_000_000,
    };
  }
  if (protocol === "vidu-video") {
    const limits = { maxVideoImageBytes: 9_999_999, maxVideoRequestBytes: 20_000_000 };
    if (key === "vidu2.0") {
      return { label: "Vidu 2.0", ...frames, ...limits, textVideo: false, ratios: ratio,
        duration: range(4, 8, 4), durations: [4, 8], resolutions: ["720p"],
        referenceVideo: { maxImages: 7, resolutions: ["720p"] } };
    }
    const q3 = key === "viduq3";
    const turbo = key === "viduq3-turbo";
    if (!q3 && !turbo) return;
    const resolutions = ["720p", "540p", "1080p"];
    return { label: q3 ? "Vidu Q3" : "Vidu Q3 Turbo", ...(turbo ? frames : { maxRefs: 0, firstFrame: false }),
      ...limits, textVideo: turbo, ratios: ratio, duration: range(3, 16), resolutions,
      ...(q3 ? { referenceVideo: { maxImages: 7, resolutions } } : {}),
    };
  }
}
