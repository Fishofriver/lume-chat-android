import { beforeEach, describe, expect, it, vi } from "vitest";

import { getVideoStatus, submitVideo } from "@/lib/client/media-service";
import { readDeclaration, resolveMediaRoute } from "@/lib/client/model-routing";
import { saveProvider } from "@/lib/client/providers";
import { parseCompatibleVideoStatus, validVideoTaskId } from "@/lib/client/video-requests";
import type { ModelOption } from "@/lib/types";

const http = vi.hoisted(() => ({ postJson: vi.fn(), getJson: vi.fn(), postMultipart: vi.fn(), cancel: vi.fn(async () => {}) }));
const files = vi.hoisted(() => ({
  downloadMedia: vi.fn(), cancelMediaDownload: vi.fn(async () => {}),
}));
vi.mock("@/lib/client/http", () => ({ LumeHttp: http, newRequestId: (name: string) => `${name}-fixture` }));
vi.mock("@/lib/client/files", () => ({ LumeFiles: files, toMediaFile: (file: unknown) => file }));

const generic = "https://relay.example.com/v1";
const image = "https://example.com/ref.jpg?k=a%2Bb";
const localImage = "data:image/png;base64,aW1hZ2U=";
const entry = (id: string): ModelOption => ({ id, label: id });
const ok = (body: unknown) => ({ ok: true, body: JSON.stringify(body) });

async function fixture(id: string, baseUrl = generic) {
  const result = await saveProvider({ name: "Fixture", baseUrl, apiStyle: "chat", apiKey: "fixture", models: [id] });
  return { providerId: result.id, model: id, prompt: "Mock prompt" };
}

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  http.postJson.mockResolvedValue(ok({ id: "video_1", status: "queued" }));
  http.postMultipart.mockResolvedValue(ok({ id: "video_1", status: "queued" }));
  files.downloadMedia.mockResolvedValue({ id: "fixture.mp4", url: "blob:fixture", mime: "video/mp4" });
});

describe("Video input roles", () => {
  it("allows paired local frame uploads on a frame-capable route even if the model also declares ordinary references", async () => {
    const model = {
      ...entry("private-video"),
      declared: readDeclaration({ type: "video", capabilities: { first_frame: true, last_frame: true,
        first_last_frames: true, reference_images: true, max_reference_images: 9 } }),
      routing: { video: { protocol: "silicon-video" } } satisfies ModelOption["routing"],
    };
    const { id } = await saveProvider({ name: "Fixture", baseUrl: generic, apiStyle: "chat", apiKey: "fixture", models: [model] });
    expect(resolveMediaRoute(generic, model, "video").spec).toMatchObject({
      firstFrame: true, firstLastFrames: true, pairedFrames: true, maxRefs: 2,
    });
    await submitVideo({ providerId: id, model: model.id, prompt: "Paired local frames",
      firstFrame: localImage, lastFrame: "data:image/png;base64,dGFpbA==" });
    expect(JSON.parse(http.postJson.mock.lastCall![0].body).images).toEqual([
      { role: "first_frame", url: localImage },
      { role: "last_frame", url: "data:image/png;base64,dGFpbA==" },
    ]);
  });

  it("honors a declared video reference limit without the generic 100-image cap", () => {
    const model = { ...entry("grok-imagine-video"), declared: readDeclaration({
      capabilities: { reference_images: true, max_reference_images: 120 },
    }) };
    expect(resolveMediaRoute(generic, model, "video").spec?.referenceVideo?.maxImages).toBe(120);
  });
});

describe("OpenAI-compatible video lifecycle", () => {
  it("submits text and one local file as multipart, with the correct pixel size", async () => {
    const input = await fixture("sora-2-pro", generic);
    await submitVideo(input);
    expect(http.postMultipart.mock.lastCall![0]).toMatchObject({
      url: generic + "/videos", fields: { model: input.model, prompt: input.prompt, seconds: "4", size: "1280x720" },
    });
    expect(http.postMultipart.mock.lastCall![0].fileBase64).toBeUndefined();
    await submitVideo({ ...input, firstFrame: localImage, aspect: "9:16", duration: 8, resolution: "1792×1024" });
    expect(http.postMultipart.mock.lastCall![0]).toMatchObject({
      fields: { size: "1024x1792", seconds: "8" }, fileField: "input_reference", fileMime: "image/png", fileBase64: "aW1hZ2U=",
    });
    await expect(submitVideo({ ...input, firstFrame: image })).rejects.toThrow(/本地图片/);
    await expect(submitVideo({ ...input, duration: 5 })).rejects.toThrow(/4、8、12/);
    expect(http.postMultipart).toHaveBeenCalledTimes(2);
  });

  it("polls without downloading until complete and binds Authorization to the content endpoint", async () => {
    const input = { ...await fixture("sora-2"), requestId: "task_%41" };
    http.getJson.mockResolvedValueOnce(ok({ status: "queued", progress: 0 }))
      .mockResolvedValueOnce(ok({ status: "in_progress", progress: "45%" }))
      .mockResolvedValueOnce(ok({ status: "completed", video: { url: "https://example.net/ignored" } }));
    await expect(getVideoStatus(input)).resolves.toMatchObject({ status: "pending" });
    await expect(getVideoStatus(input)).resolves.toMatchObject({ status: "running", progress: 45 });
    expect(files.downloadMedia).not.toHaveBeenCalled();
    await expect(getVideoStatus(input)).resolves.toMatchObject({ status: "done", file: { id: "fixture.mp4" } });
    expect(http.getJson.mock.lastCall![0].url).toBe(generic + "/videos/task_%2541");
    expect(files.downloadMedia).toHaveBeenCalledWith(expect.objectContaining({
      url: generic + "/videos/task_%2541/content", headers: { Authorization: "Bearer fixture" }, requestId: "video-download-fixture",
    }));
  });

  it("surfaces failed, canceled, unknown and invalid task responses without downloading", async () => {
    const input = { ...await fixture("sora-2"), requestId: "video_1" };
    http.getJson.mockResolvedValueOnce(ok({ status: "failed", error: { message: "fixture failure" } }))
      .mockResolvedValueOnce(ok({ status: "cancelled" })).mockResolvedValueOnce(ok({}));
    await expect(getVideoStatus(input)).resolves.toEqual({ status: "failed", error: "fixture failure" });
    await expect(getVideoStatus(input)).resolves.toMatchObject({ status: "failed", error: expect.stringContaining("取消") });
    await expect(getVideoStatus(input)).resolves.toMatchObject({ status: "failed", error: expect.stringContaining("无法识别") });
    await expect(getVideoStatus({ ...input, requestId: "../anything" })).rejects.toThrow();
    expect(files.downloadMedia).not.toHaveBeenCalled();
    expect(validVideoTaskId("..")).toBe(false);
    expect(parseCompatibleVideoStatus({ status: "IN_PROGRESS", progress: 700 })).toEqual({ status: "running", progress: 100 });
  });

  it("cancels an active result download", async () => {
    const input = { ...await fixture("sora-2"), requestId: "video_1" };
    http.getJson.mockResolvedValueOnce(ok({ status: "completed" }));
    const controller = new AbortController();
    files.downloadMedia.mockImplementationOnce(async () => {
      controller.abort();
      throw Error("canceled");
    });
    await expect(getVideoStatus({ ...input, signal: controller.signal })).rejects.toMatchObject({ code: "client_aborted" });
    expect(files.cancelMediaDownload).toHaveBeenCalledWith({ requestId: "video-download-fixture" });
  });
});
