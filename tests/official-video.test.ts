import { beforeEach, describe, expect, it, vi } from "vitest";
import { getVideoStatus, submitVideo } from "@/lib/client/media-service";
import { identifyModel, resolveMediaRoute } from "@/lib/client/model-routing";
import { fetchProviderModels, saveProvider } from "@/lib/client/providers";
import { VIDEO_SERVICES } from "@/lib/official-video-catalog";

const http = vi.hoisted(() => ({ postJson: vi.fn(), getJson: vi.fn(), postMultipart: vi.fn(), cancel: vi.fn(async () => {}) }));
const files = vi.hoisted(() => ({ downloadMedia: vi.fn(), cancelMediaDownload: vi.fn(async () => {}) }));
vi.mock("@/lib/client/http", () => ({ LumeHttp: http, newRequestId: () => "fixture" }));
vi.mock("@/lib/client/files", () => ({ LumeFiles: files, toMediaFile: (value: unknown) => value }));

const A = "data:image/png;base64,dGVzdA==";
const B = "data:image/jpeg;base64,dGFpbA==";
const output = "https://media.example.com/fixture.mp4";
const ok = (body: unknown) => ({ ok: true, body: JSON.stringify(body) });

async function input(protocol: typeof VIDEO_SERVICES[number]["protocol"], id?: string) {
  const p = VIDEO_SERVICES.find(s => s.protocol === protocol)!;
  const model = id ?? p.models[0];
  const { id: providerId } = await saveProvider({ name: p.name, baseUrl: p.baseUrl, apiStyle: "chat", apiKey: "fixture", models: [model] });
  return { providerId, model, prompt: "A synthetic landscape" };
}

beforeEach(() => {
  vi.resetAllMocks();
  files.downloadMedia.mockResolvedValue({ id: "fake.mp4", mime: "video/mp4" });
});

describe("official platform video", () => {
  it.each(VIDEO_SERVICES)("routes presets for $name as video", service => {
    for (const id of service.models) {
      expect(identifyModel(service.baseUrl, { id, label: id }).uses).toEqual(["video"]);
      expect(resolveMediaRoute(service.baseUrl, { id, label: id }, "video").spec?.protocol).toBe(service.protocol);
    }
  });

  it("submits Ark paired frames, polls and downloads without forwarding the key", async () => {
    const req = await input("ark-video");
    http.postJson.mockResolvedValueOnce(ok({ id: "cgt-1", status: "queued" }));
    const task = await submitVideo({ ...req, firstFrame: A, lastFrame: B });
    const call = http.postJson.mock.lastCall![0];
    expect(call).toMatchObject({ url: "https://ark.cn-beijing.volces.com/api/v3/contents/generations/tasks", direct: true,
      headers: { Authorization: "Bearer fixture" } });
    expect(JSON.parse(call.body).content).toEqual([
      { type: "text", text: req.prompt },
      { type: "image_url", role: "first_frame", image_url: { url: A } },
      { type: "image_url", role: "last_frame", image_url: { url: B } },
    ]);
    await expect(submitVideo({ ...req, lastFrame: B })).rejects.toThrow(/添加首帧/);
    http.getJson.mockResolvedValueOnce(ok({ id: "cgt-1", status: "running" }))
      .mockResolvedValueOnce(ok({ status: "succeeded", content: { video_url: output } }));
    await expect(getVideoStatus({ ...req, requestId: task.requestId })).resolves.toMatchObject({ status: "running" });
    await expect(getVideoStatus({ ...req, requestId: task.requestId })).resolves.toMatchObject({ status: "done" });
    expect(files.downloadMedia.mock.lastCall![0]).toMatchObject({ url: output });
    expect(files.downloadMedia.mock.lastCall![0]).not.toHaveProperty("headers");
  });

  it.each([
    ["ark-video", "doubao-seedance-2-0-260128", 9],
    ["ark-video", "doubao-seedance-2-5-260628", 30],
    ["ark-video", "doubao-seedance-2-6-261215", 30],
    ["dashscope-video", "wan3.0-video", 10],
    ["vidu-video", "viduq3", 7],
    ["kling-video", "kling-4.0", 10],
  ] as const)("%s %s accepts exactly %d local references", async (protocol, id, max) => {
    const req = await input(protocol, id);
    const refs = Array.from({ length: max }, (_, i) => i % 2 ? B : A);
    const ready = protocol === "ark-video" ? { id: "fixture" }
      : protocol === "dashscope-video" ? { output: { task_id: "fixture" } }
      : protocol === "kling-video" ? { code: 0, data: { id: "fixture" } } : { task_id: "fixture" };
    http.postJson.mockResolvedValueOnce(ok(ready));
    await submitVideo({ ...req, referenceImages: refs });
    const payload = JSON.parse(http.postJson.mock.lastCall![0].body);
    const sent = protocol === "ark-video" ? payload.content.slice(1).map((x: {image_url: {url: string}}) => x.image_url.url)
      : protocol === "dashscope-video" ? payload.input.media.map((x: {url: string}) => x.url)
      : protocol === "kling-video" ? payload.contents.slice(1).map((x: {url: string}) => x.url) : payload.images;
    expect(sent).toEqual(protocol === "kling-video" ? refs.map(x => x.split(",")[1]) : refs);
    await expect(submitVideo({ ...req, referenceImages: [...refs, A] })).rejects.toThrow("最多支持 " + max + " 张");
    expect(http.postJson).toHaveBeenCalledTimes(1);
  });

  it("parses DashScope async responses and terminal failures", async () => {
    const req = await input("dashscope-video");
    http.postJson.mockResolvedValueOnce(ok({ output: { task_id: "dash-1", task_status: "PENDING" } }));
    const task = await submitVideo(req);
    expect(http.postJson.mock.lastCall![0]).toMatchObject({
      url: "https://dashscope.aliyuncs.com/api/v1/services/aigc/video-generation/video-synthesis",
      headers: { "X-DashScope-Async": "enable" },
    });
    http.getJson.mockResolvedValueOnce(ok({ output: { task_status: "FAILED", code: "DataInspectionError" } }));
    await expect(getVideoStatus({ ...req, requestId: task.requestId })).resolves.toMatchObject({ status: "failed" });
    expect(http.getJson.mock.lastCall![0].url).toBe("https://dashscope.aliyuncs.com/api/v1/tasks/dash-1");
  });

  it("uses Kling 4.0 task query and locates the video output", async () => {
    const req = await input("kling-video");
    http.postJson.mockResolvedValueOnce(ok({ code: 0, data: { id: "kl-1" } }));
    const task = await submitVideo({ ...req, firstFrame: A, lastFrame: B });
    expect(http.postJson.mock.lastCall![0].url).toBe("https://api-beijing.klingai.com/image-to-video/kling-4.0");
    expect(JSON.parse(http.postJson.mock.lastCall![0].body).contents.slice(1)).toMatchObject([
      { type: "first_frame", url: "dGVzdA==" }, { type: "last_frame", url: "dGFpbA==" },
    ]);
    http.getJson.mockResolvedValueOnce(ok({ code: 0, data: [{ id: "kl-1", status: "succeeded",
      outputs: [{ type: "audio", url: "https://media.example.com/audio.mp3" }, { type: "video", url: output }] }] }));
    await expect(getVideoStatus({ ...req, requestId: task.requestId })).resolves.toMatchObject({ status: "done" });
    expect(http.getJson.mock.lastCall![0].url).toBe("https://api-beijing.klingai.com/tasks?task_ids=kl-1");
    expect(files.downloadMedia.mock.lastCall![0].url).toBe(output);
  });

  it("uploads PixVerse files to its official API and retains 64-bit IDs", async () => {
    const req = await input("pixverse-video", "v6");
    const response = (key: string, id: string) => ({ ok: true, body: '{"ErrCode":0,"Resp":{"' + key + '":' + id + '}}' });
    http.postMultipart.mockResolvedValueOnce(response("img_id", "9007199254740993")).mockResolvedValueOnce(response("img_id", "9007199254740995"));
    http.postJson.mockResolvedValueOnce(response("video_id", "9007199254740997"));
    const submit = await submitVideo({ ...req, firstFrame: A, lastFrame: B });
    expect(submit.requestId).toBe("9007199254740997");
    expect(http.postMultipart.mock.lastCall![0]).toMatchObject({ fileField: "image", fileBase64: "dGFpbA==",
      headers: { "API-KEY": "fixture", "Ai-trace-id": expect.any(String) },
      url: "https://app-api.pixverse.ai/openapi/v2/image/upload" });
    const sent = http.postJson.mock.lastCall![0];
    expect(sent.url).toContain("/transition/generate");
    expect(sent.body).toContain('"first_frame_img":9007199254740993');
    expect(sent.body).toContain('"last_frame_img":9007199254740995');
    http.getJson.mockResolvedValueOnce(ok({ ErrCode: 0, Resp: { status: 1, url: output } }));
    await expect(getVideoStatus({ ...req, requestId: submit.requestId })).resolves.toMatchObject({ status: "done" });
    expect(http.getJson.mock.lastCall![0].url).toContain("/result/9007199254740997");
  });

  it("blocks PixVerse generation when upload fails or is cancelled", async () => {
    const req = await input("pixverse-video");
    http.postMultipart.mockResolvedValueOnce(ok({ ErrCode: 400, Resp: null }));
    await expect(submitVideo({ ...req, firstFrame: A })).rejects.toThrow(/400/);
    const controller = new AbortController();
    http.postMultipart.mockImplementationOnce(async () => {
      controller.abort();
      return ok({ ErrCode: 0, Resp: { img_id: 42 } });
    });
    await expect(submitVideo({ ...req, firstFrame: A, signal: controller.signal })).rejects.toMatchObject({ code: "client_aborted" });
    expect(http.cancel).toHaveBeenCalled();
    expect(http.postJson).not.toHaveBeenCalled();
  });

  it("routes Vidu frames to its paired endpoint with Token authorization", async () => {
    const req = await input("vidu-video");
    http.postJson.mockResolvedValueOnce(ok({ task_id: "vidu-1" }));
    const task = await submitVideo({ ...req, firstFrame: A, lastFrame: B });
    expect(http.postJson.mock.lastCall![0]).toMatchObject({
      url: "https://api.vidu.cn/ent/v2/start-end2video", headers: { Authorization: "Token fixture" },
    });
    expect(JSON.parse(http.postJson.mock.lastCall![0].body).images).toEqual([A, B]);
    http.getJson.mockResolvedValueOnce(ok({ state: "success", creations: [{ url: output }] }));
    await expect(getVideoStatus({ ...req, requestId: task.requestId })).resolves.toMatchObject({ status: "done" });
    expect(http.getJson.mock.lastCall![0].url).toContain("/ent/v2/tasks/vidu-1/creations");
  });

  it("keeps MiniMax H3 paired and reference roles on v2", async () => {
    const req = await input("minimax-video");
    http.postJson.mockResolvedValueOnce(ok({ task_id: "mm-1" })).mockResolvedValueOnce(ok({ task_id: "mm-2" }));
    const task = await submitVideo({ ...req, firstFrame: A, lastFrame: B });
    expect(http.postJson.mock.lastCall![0].url).toContain("/v2/video_generation");
    expect(JSON.parse(http.postJson.mock.lastCall![0].body).content.slice(1)).toMatchObject([
      { role: "first_frame", image_url: { url: A } }, { role: "last_frame", image_url: { url: B } },
    ]);
    await submitVideo({ ...req, referenceImages: [A, B] });
    expect(JSON.parse(http.postJson.mock.lastCall![0].body).content.slice(1)).toMatchObject([
      { role: "reference_image", image_url: { url: A } }, { role: "reference_image", image_url: { url: B } },
    ]);
    http.getJson.mockResolvedValueOnce(ok({ task: { status: "succeeded", content: { url: output } } }));
    await expect(getVideoStatus({ ...req, requestId: task.requestId })).resolves.toMatchObject({ status: "done" });
  });

  it("rejects URL inputs before sending and does not apply official profiles to other hosts", async () => {
    const req = await input("ark-video");
    await expect(submitVideo({ ...req, firstFrame: "https://example.com/image.png" })).rejects.toThrow(/本地图片/);
    const id = "v7";
    expect(identifyModel("https://app-api.pixverse.ai.example.com", { id, label: id }).uses).toEqual([]);
    const list = await fetchProviderModels({ baseUrl: "https://app-api.pixverse.ai" });
    expect(list).toMatchObject({ ok: true, models: ["v7", "v6", "c1"] });
    expect(http.getJson).not.toHaveBeenCalled();
    expect(http.postJson).not.toHaveBeenCalled();
  });
});
