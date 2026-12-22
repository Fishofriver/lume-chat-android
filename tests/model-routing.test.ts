import { beforeEach, describe, expect, it, vi } from "vitest";
import { getMediaModelsResponse, mediaGroups } from "@/lib/client/media-models";
import { chatCapabilities, frameError, identifyModel, readDeclaration, resolveMediaRoute, sanitizeRouting } from "@/lib/client/model-routing";
import { fetchProviderModels, getModelsResponse, getStoredProvider, listProviderMetas, recordSuccess, resolveChatProvider, saveProvider } from "@/lib/client/providers";
import { submitVideo, generateImages } from "@/lib/client/media-service";
import { resolveMediaSelection } from "@/lib/client/tool-executor";
import type { ModelOption, ModelRouting } from "@/lib/types";

const http = vi.hoisted(() => ({ getJson: vi.fn(), postJson: vi.fn() }));
vi.mock("@/lib/client/http", () => ({ LumeHttp: http, newRequestId: () => "fixture" }));
const baseUrl = "https://example.invalid/v1";
const star = "https://starlinkaisite.com/v1";
const make = (id: string, routing?: ModelRouting): ModelOption => ({ id, label: id, routing });
const provider = { name: "Fixture", baseUrl, apiStyle: "chat" as const };
const image = "data:image/png;base64,dGVzdA==";

beforeEach(() => {
  vi.clearAllMocks();
  http.postJson.mockResolvedValue({ ok: true, body: JSON.stringify({ request_id: "simulated" }) });
});

describe("model identity and availability", () => {
  it.each(["seedance2.0-fast", "seedance2.5", "seedance2.5-flash", "seedance-2.6", "seedance-2.6-flash",
    "kling-4.0-flash", "vidu-q4", "happywan-1", "gk-video-3.5-lk", "grok-imagine-video-1.5（按次）", "relay/MiniMax-H3-Lite"])("keeps %s in video", id => {
    expect(identifyModel(star, make(id)).uses).toEqual(["video"]);
    const route = resolveMediaRoute(star, make(id), "video");
    expect(route.reason).toContain("已停用 StarAI");
    expect(route.spec).toBeUndefined();
  });
  it.each(["gpt-image-2", "gpt-image-2.5-flare", "gpt-image-2.6-sunburst", "MiniMaxAI/MiniMax-H3-Image", "channel/MINIMAX-H3-IMAGE-HIGHSPEED"])("only shows %s in image", id => {
    expect(identifyModel(baseUrl, make(id)).uses).toEqual(["image"]);
    expect(resolveMediaRoute(baseUrl, make(id), "image").spec?.id).toBe(id);
    expect(resolveMediaRoute(baseUrl, make(id), "video").spec).toBeUndefined();
  });
  it("keeps unknown, speech and utility models out of the chat picker", async () => {
    await saveProvider({ ...provider, models: ["opaque-123", "whisper-1", "FunAudioLLM/SenseVoiceSmall", "Qwen3-ASR", "text-embedding-3", "ocr", "deepseek-chat"] });
    expect(getModelsResponse().providers[0].models.map(m => m.id)).toEqual(["deepseek-chat"]);
    expect(listProviderMetas()[0].models).toHaveLength(7);
    expect(identifyModel(baseUrl, make("opaque-123")).uses).toEqual([]);
    expect(identifyModel(baseUrl, make("FunAudioLLM/SenseVoiceSmall")).uses).toEqual(["audio"]);
  });
  it("keeps the raw model ID even when matching an alias", async () => {
    const id = "relay/grok-imagine-video-1.5（按次）";
    const stored = await saveProvider({ ...provider, models: [id] });
    expect(getMediaModelsResponse().providers[0].models[0].referenceVideo?.maxImages).toBe(14);
    await submitVideo({ providerId: stored.id, model: id, prompt: "fixture", referenceImages: [image] });
    const request = http.postJson.mock.calls[0][0];
    expect(JSON.parse(request.body)).toMatchObject({ model: id, reference_images: [{ url: image }] });
  });
  it("exposes a pending video through management, never as a runnable fallback", async () => {
    const id = "unverified-video";
    const saved = await saveProvider({ ...provider, baseUrl: star, models: [id] });
    const media = getMediaModelsResponse();
    expect(media.defaultVideo).toBeNull();
    expect(mediaGroups(media, "video")[0].models[0]).toMatchObject({ id, disabled: true });
    expect(() => resolveMediaSelection(media, "video")).toThrow();
    await expect(submitVideo({ providerId: saved.id, model: id, prompt: "fixture" })).rejects.toThrow(/StarAI/);
    expect(http.postJson).not.toHaveBeenCalled();
  });
  it("isolates same-name models by provider and respects model-specific chat protocol", async () => {
    const id = "shared";
    const p1 = await saveProvider({ ...provider, models: [make(id, { uses: ["chat"], chat: "messages" })] });
    const p2 = await saveProvider({ ...provider, models: [make(id, { uses: ["image", "video"], video: { protocol: "xai-video" } })] });
    expect((await resolveChatProvider(p1.id, id)).provider?.apiStyle).toBe("messages");
    expect((await resolveChatProvider(p2.id, id)).provider).toBeUndefined();
    expect(getModelsResponse().defaultSelection?.providerId).toBe(p1.id);
    const media = getMediaModelsResponse();
    expect(mediaGroups(media, "image")[0].models).toHaveLength(1);
    expect(mediaGroups(media, "video")[0].models).toHaveLength(1);
    expect(media.providers[0].models.map(m => m.kind)).toEqual(["image", "video"]);
  });
  it("ignores a saved image selection when resolving a video tool", async () => {
    const saved = await saveProvider({ ...provider, models: ["gpt-image-2", "grok-imagine-video"] });
    localStorage.setItem("lume.media.prefs.video", JSON.stringify({ selection: { providerId: saved.id, model: "gpt-image-2" } }));
    expect(resolveMediaSelection(getMediaModelsResponse(), "video").model).toBe("grok-imagine-video");
    expect(mediaGroups(getMediaModelsResponse(), "video")[0].models.map(m => m.id)).toEqual(["grok-imagine-video"]);
  });
});

describe("discovery and precedence", () => {
  it("preserves over 300 entries and metadata, excludes duplicate IDs and flags malformed IDs", async () => {
    const items = Array.from({ length: 352 }, (_, i) => ({ id: `custom-${i}`, output_modalities: ["text"] }));
    http.getJson.mockResolvedValueOnce({ ok: true, body: JSON.stringify({ data: [...items, items[1], { id: "x".repeat(201) },
      { model_name: "mixed", supported_endpoint_types: ["openai", "openai-video"], verified: { uses: ["chat"] } }] }) });
    const fetched = await fetchProviderModels({ baseUrl });
    expect(fetched.models).toHaveLength(353);
    expect(fetched.notice).toContain("1 条");
    const saved = await saveProvider({ ...provider, models: fetched.entries! });
    expect(saved.models).toHaveLength(353);
    expect(getModelsResponse().providers[0].models).toHaveLength(352);
    expect(saved.models.at(-1)?.verified).toBeUndefined();
    expect(getMediaModelsResponse().providers[0].models[0]).toMatchObject({ id: "mixed", protocol: "openai-video" });
    await expect(saveProvider({ ...provider, models: ["chat", "x".repeat(201)] })).rejects.toThrow(/长度/);
  });
  it("prioritizes explicit controls over successful calls, declarations and name inference", async () => {
    const model = { ...make("gpt-image-2"), declared: readDeclaration({ output_modalities: ["text"], capabilities: { vision: true } }), capabilities: { vision: "off" as const } };
    const saved = await saveProvider({ ...provider, models: [model] });
    expect(chatCapabilities(model)?.vision).toBe("off");
    const current = (await getStoredProvider(saved.id))!;
    recordSuccess(current, model.id, "chat", "responses");
    expect((await resolveChatProvider(saved.id, model.id)).provider?.apiStyle).toBe("responses");
    const original = listProviderMetas()[0];
    const edited = { ...original.models[0], routing: { uses: ["video" as const], video: { protocol: "xai-video" } } };
    await saveProvider({ ...original, models: [edited] });
    expect(getModelsResponse().configured).toBe(false);
    expect(getMediaModelsResponse().defaultVideo?.model).toBe(model.id);
    expect(listProviderMetas()[0].models[0].capabilities?.vision).toBe("off");
  });
  it("rejects unknown protocols and invalid limits from stored data", () => {
    expect(sanitizeRouting({ uses: ["image", "invalid"], image: { maxImages: -5, protocol: "xai-video" } })).toEqual({ uses: ["image"] });
    expect(sanitizeRouting({ video: { protocol: "invalid" } })).toBeUndefined();
  });
});

describe("media capability enforcement", () => {
  const model = make("private-video", { uses: ["video"], video: {
    protocol: "xai-video", first: "on", last: "on", pair: "off", references: "on", text: "off",
    minSeconds: 4, maxSeconds: 8, maxImages: 2, transport: "base64", resolutions: ["720p"],
  } });
  it("validates combinations before the provider can be charged", async () => {
    const saved = await saveProvider({ ...provider, models: [model] });
    const common = { providerId: saved.id, model: model.id, prompt: "test" };
    const spec = getMediaModelsResponse().providers[0].models[0];
    expect(spec.referenceVideo?.maxImages).toBe(2);
    expect(frameError(spec, true, true, 0)).toMatch(/同时/);
    for (const patch of [{}, { firstFrame: image, lastFrame: image }, { firstFrame: image, referenceImages: [image] },
      { referenceImages: [image, image, image] }, { lastFrame: image, duration: 9 }, { lastFrame: image, resolution: "360p" }]) {
      await expect(submitVideo({ ...common, ...patch })).rejects.toThrow();
    }
    expect(http.postJson).not.toHaveBeenCalled();
    await submitVideo({ ...common, lastFrame: image, duration: 5 });
    expect(JSON.parse(http.postJson.mock.calls[0][0].body)).toMatchObject({ last_frame: { url: "dGVzdA==" }, duration: 5 });
  });
  it("blocks unsupported features instead of pretending a protocol exists", () => {
    expect(resolveMediaRoute(baseUrl, make("video-a", { video: { protocol: "silicon-video", references: "on" } }), "video").reason).toContain("普通参考图");
    expect(resolveMediaRoute(baseUrl, make("grok-imagine-video", { video: { transport: "url" } }), "video").reason).toContain("仅提供本机图片");
  });
  it("requires a source image for edit-only models and enforces count", async () => {
    const id = "my-image";
    const saved = await saveProvider({ ...provider, models: [make(id, { image: { edit: "on", text: "off", maxImages: 1 } })] });
    for (const refs of [[], [image, image]]) await expect(generateImages({ providerId: saved.id, model: id, prompt: "test", refs })).rejects.toThrow();
    expect(http.postJson).not.toHaveBeenCalled();
  });
});

describe("channel declarations and enabled model boundaries", () => {
  it("does not mistake a GPT Image entry naming the generic openai endpoint for chat", () => {
    const declared = readDeclaration({ id: "gpt-image-2.6", supported_endpoint_types: ["openai"] });
    // A generic endpoint is not an explicit output declaration. Resolve the ID via the catalog.
    expect(declared?.uses).toBeUndefined();
    const model = { ...make("gpt-image-2.6"), declared };
    expect(identifyModel(star, model).uses).toEqual(["image"]);
    expect(resolveMediaRoute(star, model, "image").spec?.kind).toBe("image");
  });
  it("retains declared multimodality when route verification succeeds for chat", () => {
    const model = { ...make("gpt-image-2.6"), declared: readDeclaration({ output_modalities: ["text", "image"] }),
      verified: { uses: ["chat" as const], chat: "responses" as const } };
    expect(identifyModel(baseUrl, model).uses).toEqual(["chat", "image"]);
  });
});
