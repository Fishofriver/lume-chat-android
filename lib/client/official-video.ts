import type { OfficialVideoProtocol } from "@/lib/official-video-catalog";
import { parseCompatibleVideoStatus, validVideoTaskId, type CompatibleVideoParams } from "@/lib/client/video-requests";
import { MediaError } from "@/lib/client/errors";

type Images = { first?: string; last?: string; references: string[] };
type Json = Record<string, unknown>;
export const videoRecord = (value: unknown): Json =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Json : {};
const firstRecord = (value: unknown): Json => videoRecord(Array.isArray(value) ? value[0] : undefined);
const asString = (value: unknown) => typeof value === "string" ? value : undefined;

const arkPath = "/api/v3/contents/generations/tasks";
const dashPath = "/api/v1/services/aigc/video-generation/video-synthesis";
const klingPath = "/v1/videos/";
const pixPath = "/openapi/v2/video/";
const viduPath = "/ent/v2/";

function b64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

async function klingBearer(credential: string) {
  const pair = /^([^:\s]+):([^:\s]+)$/.exec(credential);
  if (!pair) return credential;
  if (!crypto.subtle) throw new MediaError(400, "auth_error", "当前环境无法生成可灵鉴权令牌。");
  const encoder = new TextEncoder();
  const now = Math.floor(Date.now() / 1000);
  const jwtPart = (value: Json) => b64url(encoder.encode(JSON.stringify(value)));
  const head = jwtPart({ alg: "HS256", typ: "JWT" });
  const payload = jwtPart({ iss: pair[1], exp: now + 900, nbf: now - 5 });
  const message = head + "." + payload;
  const key = await crypto.subtle.importKey("raw", encoder.encode(pair[2]), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return message + "." + b64url(new Uint8Array(signature));
}

export async function officialVideoHeaders(
  protocol: OfficialVideoProtocol, credential: string, submit = false, legacyKling = false,
): Promise<Record<string, string>> {
  if (!credential.trim()) throw new MediaError(400, "auth_error", "请先在服务商设置中填写 API 凭证。");
  const common = { "Content-Type": "application/json", Accept: "application/json" };
  if (protocol === "pixverse-video") {
    return { ...common, "API-KEY": credential, "Ai-trace-id": crypto.randomUUID() };
  }
  const auth = protocol === "vidu-video" ? "Token " + credential
    : "Bearer " + (protocol === "kling-video" && legacyKling ? await klingBearer(credential) : credential);
  return { ...common, Authorization: auth,
    ...(protocol === "dashscope-video" && submit ? { "X-DashScope-Async": "enable" } : {}) };
}

export function buildOfficialVideoRequest(
  protocol: OfficialVideoProtocol, model: string, prompt: string, images: Images, params: CompatibleVideoParams,
): { path: string; body: Json; taskType?: string } {
  const { first, last, references } = images;
  const { aspect, duration, resolution } = params;
  const frames = [...(first ? [{ role: "first_frame", image: first }] : []),
    ...(last ? [{ role: "last_frame", image: last }] : [])];
  const roles = references.length ? references.map(image => ({ role: "reference_image", image })) : frames;
  switch (protocol) {
    case "ark-video":
      return { path: arkPath, body: {
        model, content: [{ type: "text", text: prompt },
          ...roles.map(({ role, image }) => ({ type: "image_url", image_url: { url: image }, role }))],
        duration, resolution, ratio: frames.length ? undefined : aspect, watermark: false,
      } };
    case "dashscope-video":
      return { path: dashPath, body: {
        model, input: { prompt, ...(roles.length ? { media: roles.map(({ role, image }) => ({ type: role, url: image })) } : {}) },
        parameters: { duration, resolution, ratio: frames.length ? undefined : aspect },
      } };
    case "kling-video": {
      if (/^kling-[34]\.0(?:-omni|-flash)?$/i.test(model)) {
        const taskType = "tasks";
        const path = references.length || model.toLowerCase().endsWith("-omni") ? "omni-video" : frames.length ? "image-to-video" : "text-to-video";
        return { path: "/" + path + "/" + model, taskType, body: {
          ...(roles.length || path === "omni-video" ? { contents: [{ type: "prompt", text: prompt }, ...roles.map(({ role, image }, i) =>
            ({ type: role === "reference_image" ? "refer_image" : role, url: image, id: "image" + (i + 1) }))] } : { prompt }),
          settings: { duration, resolution, aspect_ratio: frames.length ? undefined : aspect },
        } };
      }
      const taskType = model.toLowerCase().includes("omni") ? "omni-video" : frames.length ? "image2video" : "text2video";
      const content = taskType === "omni-video"
        ? { image_list: roles.map(({ role, image }) => ({ image_url: image,
            ...(role === "first_frame" ? { type: "first_frame" } : role === "last_frame" ? { type: "end_frame" } : {}) })) }
        : { image: first, image_tail: last };
      return { path: klingPath + taskType, taskType, body: {
        model_name: model, prompt, duration: duration === undefined ? undefined : String(duration),
        aspect_ratio: frames.length ? undefined : aspect,
        mode: last || taskType === "omni-video" || model.toLowerCase() === "kling-v2-5-turbo" ? "pro" : "std",
        ...content,
      } };
    }
    case "pixverse-video": {
      const common = { model, prompt, duration: duration ?? 5, quality: resolution ?? "720p" };
      if (references.length) {
        return { path: pixPath + "fusion/generate", body: { ...common, aspect_ratio: aspect ?? "16:9",
          image_references: references.map((img_id, i) => ({ img_id, ref_name: "image" + (i + 1) })) } };
      }
      if (last) return { path: pixPath + "transition/generate", body: { ...common, first_frame_img: first, last_frame_img: last } };
      if (first) return { path: pixPath + "img/generate", body: { ...common, img_id: first } };
      return { path: pixPath + "text/generate", body: { ...common, aspect_ratio: aspect ?? "16:9" } };
    }
    case "vidu-video":
      return { path: viduPath + (references.length ? "reference2video" : last ? "start-end2video" : first ? "img2video" : "text2video"), body: {
        model, prompt, duration, resolution,
        ...(roles.length ? { images: roles.map(item => item.image) } : {}),
        aspect_ratio: frames.length ? undefined : aspect,
      } };
  }
}

// PixVerse response fields are int64. Keep decimal digits intact through JS.
const pixResponseId = /([{,]\s*"(?:img_id|video_id)"\s*:\s*)([0-9]+)(?=\s*[,}])/g;
const pixRequestId = /([{,]"(?:img_id|first_frame_img|last_frame_img)":)"([1-9]\d{0,18})"/g;
export function parsePixVerseJson(text: string): unknown {
  return JSON.parse(text.replace(pixResponseId, '$1"$2"'));
}
export function stringifyPixVerseVideo(body: Json): string {
  return JSON.stringify(body).replace(pixRequestId, "$1$2");
}
function pixId(value: unknown): string {
  const s = typeof value === "number" && Number.isSafeInteger(value) ? String(value) : asString(value) ?? "";
  return /^[1-9]\d{0,18}$/.test(s) ? s : "";
}

function providerCode(value: unknown): string {
  const s = typeof value === "number" ? String(value) : typeof value === "string" ? value : "";
  return /^[a-z0-9][a-z0-9_.-]{0,64}$/i.test(s) ? s : "";
}

function rejectBusiness(code: unknown, where: string): never {
  const label = providerCode(code);
  throw new MediaError(400, "provider_rejected", where + (label ? "（" + label + "）" : "") + "。");
}

function officialData(protocol: OfficialVideoProtocol, raw: unknown): Json {
  const result = videoRecord(raw);
  if (protocol === "pixverse-video" || protocol === "kling-video") {
    const code = protocol === "kling-video" ? result.code : result.ErrCode;
    if (code !== 0 && code !== "0") rejectBusiness(code, "服务商未接受视频请求");
    return protocol === "kling-video" && Array.isArray(result.data) ? firstRecord(result.data)
      : videoRecord(protocol === "kling-video" ? result.data : result.Resp);
  }
  if (protocol === "dashscope-video") {
    if (result.code) rejectBusiness(result.code, "阿里云百炼未接受视频请求");
    return videoRecord(result.output);
  }
  return result;
}

export function pixUploadedImageId(raw: unknown): string {
  const id = pixId(officialData("pixverse-video", raw).img_id);
  if (!id) throw new MediaError(502, "invalid_response", "PixVerse 未返回有效的图片 ID。");
  return id;
}

export function officialVideoTaskId(protocol: OfficialVideoProtocol, raw: unknown, taskType?: string): string {
  const result = officialData(protocol, raw);
  const id = protocol === "pixverse-video" ? pixId(result.video_id)
    : asString(protocol === "ark-video" || taskType === "tasks" ? result.id : result.task_id) ?? "";
  if (!validVideoTaskId(id)) return "";
  return protocol === "kling-video" ? taskType + ":" + id : id;
}

export function officialVideoStatusPath(protocol: OfficialVideoProtocol, id: string): string {
  if (protocol === "kling-video") {
    const m = /^(tasks|image2video|text2video|omni-video):(.+)$/.exec(id);
    if (!m || !validVideoTaskId(m[2])) throw new MediaError(400, "invalid_request", "可灵任务 ID 不正确。");
    if (m[1] === "tasks") return "/tasks?task_ids=" + encodeURIComponent(m[2]);
    return klingPath + m[1] + "/" + encodeURIComponent(m[2]);
  }
  const safe = encodeURIComponent(id);
  switch (protocol) {
    case "ark-video": return arkPath + "/" + safe;
    case "dashscope-video": return "/api/v1/tasks/" + safe;
    case "pixverse-video": return pixPath + "result/" + safe;
    case "vidu-video": return viduPath + "tasks/" + safe + "/creations";
  }
}

export function parseOfficialVideoStatus(protocol: OfficialVideoProtocol, raw: unknown): {
  status: "pending" | "running" | "done" | "failed"; progress?: number; url?: string; error?: string;
} {
  const task = officialData(protocol, raw);
  if (protocol === "pixverse-video") {
    switch (String(task.status)) {
      case "1": return { status: "done", progress: 100, url: asString(task.url) };
      case "5": return { status: "running" };
      case "7": return { status: "failed", error: "PixVerse 内容审核未通过。" };
      case "8": return { status: "failed", error: "PixVerse 视频生成失败。" };
      default: return { status: "failed", error: "PixVerse 返回了无法识别的视频任务状态。" };
    }
  }
  const status = String(protocol === "dashscope-video" || protocol === "kling-video" ? task.task_status ?? task.status
    : protocol === "vidu-video" ? task.state : task.status).toLowerCase();
  const aliases: Record<string, string> = {
    succeed: "success", created: "queued", queueing: "queued", submitted: "queued", unknown: "failed",
  };
  const url = protocol === "ark-video" ? asString(videoRecord(task.content).video_url)
    : protocol === "dashscope-video" ? asString(task.video_url)
    : protocol === "kling-video" ? asString(Array.isArray(task.outputs) ? videoRecord(task.outputs.find(item => videoRecord(item).type === "video")).url : undefined) ?? asString(firstRecord(videoRecord(task.task_result).videos).url)
    : asString(firstRecord(task.creations).url);
  const code = providerCode(task.code ?? videoRecord(task.error).code ?? task.err_code);
  return { ...parseCompatibleVideoStatus({ status: aliases[status] ?? status, progress: task.progress,
    error: code ? "视频生成失败（" + code + "）。" : undefined }), url };
}
