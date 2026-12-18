import { describe, expect, it } from "vitest";

import {
  LEGACY_MEDIA_KEYS,
  UNIFIED_STORAGE_KEY,
  defaultConversationTitle,
  ensureAllKinds,
  loadUnifiedConversations,
  sanitizeMediaTurn,
  saveUnifiedConversations,
} from "@/lib/client/conversations";
import {
  MEDIA_LIBRARY_KEY,
  collectMediaFromConversations,
  loadMediaLibrary,
  mediaFileDisplayName,
  mediaFileExt,
  saveMediaLibrary,
} from "@/lib/client/media-library";
import { CHAT_STORAGE_KEY } from "@/lib/client/storage";
import type {
  ChatFile,
  ChatMessage,
  Conversation,
  MediaLibraryItem,
  MediaTurn,
} from "@/lib/types";

function message(role: ChatMessage["role"], content: string, extra: Partial<ChatMessage> = {}): ChatMessage {
  return { id: `m-${Math.random()}`, role, content, createdAt: 1, ...extra };
}

function conversation(patch: Partial<Conversation> & { id: string }): Conversation {
  return {
    id: patch.id,
    kind: patch.kind ?? "chat",
    title: patch.title ?? "title",
    createdAt: patch.createdAt ?? 1,
    updatedAt: patch.updatedAt ?? 1,
    archived: patch.archived ?? false,
    messages: patch.messages ?? [],
    turns: patch.turns ?? [],
  };
}

function file(id: string, mime: string, patch: Partial<ChatFile> = {}): ChatFile {
  return { id, name: id, url: `https://localhost/${id}`, mime, bytes: 10, ...patch };
}

describe("unified conversations", () => {
  it("migrates legacy chat and media conversations and fills every kind", () => {
    localStorage.setItem(
      CHAT_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        conversations: [
          {
            id: "c1",
            title: "old chat",
            createdAt: 10,
            updatedAt: 20,
            messages: [{ id: "m1", role: "user", content: "hi", createdAt: 1 }],
          },
        ],
        activeId: "c1",
      }),
    );
    localStorage.setItem(
      LEGACY_MEDIA_KEYS.image,
      JSON.stringify({
        conversations: [
          {
            id: "i1",
            title: "old image",
            createdAt: 11,
            updatedAt: 21,
            turns: [{ role: "user", text: "a cat", createdAt: 2 }],
          },
        ],
      }),
    );
    localStorage.setItem(
      LEGACY_MEDIA_KEYS.video,
      JSON.stringify({ turns: [{ role: "user", text: "a video", createdAt: 3 }] }),
    );

    const result = loadUnifiedConversations();
    expect(result.migrated).toBe(true);
    expect(result.activeByKind.chat).toBe("c1");
    expect(result.conversations.filter((c) => c.kind === "chat")).toHaveLength(1);
    const image = result.conversations.find((c) => c.id === "i1");
    expect(image?.kind).toBe("image");
    expect(image?.turns[0].text).toBe("a cat");
    expect(result.conversations.some((c) => c.kind === "video")).toBe(true);
    expect(result.conversations.some((c) => c.kind === "image" && c.title === "old image")).toBe(true);
  });

  it("reads unified data, keeps active ids when valid, and otherwise picks the latest", () => {
    localStorage.setItem(
      UNIFIED_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        conversations: [
          conversation({ id: "c-old", kind: "chat", updatedAt: 5 }),
          conversation({ id: "c-new", kind: "chat", updatedAt: 9 }),
          conversation({ id: "i1", kind: "image", updatedAt: 2 }),
          conversation({ id: "v1", kind: "video", updatedAt: 3 }),
        ],
        activeByKind: { chat: "c-new", image: "missing", video: "v1" },
      }),
    );
    const result = loadUnifiedConversations();
    expect(result.migrated).toBe(false);
    expect(result.activeByKind).toEqual({ chat: "c-new", image: "i1", video: "v1" });
  });

  it("creates missing kinds and exposes defaults", () => {
    const result = ensureAllKinds(
      [conversation({ id: "c1", kind: "chat" })],
      { chat: "c1", image: "none", video: "none" },
    );
    expect(result.conversations.map((c) => c.kind).sort()).toEqual(["chat", "image", "video"]);
    expect(defaultConversationTitle("image")).toBe("新的生图对话");
    expect(defaultConversationTitle("video")).toBe("新的生视频对话");
    expect(defaultConversationTitle("chat")).toBe("新对话");
  });

  it("serializes safely: chat turns are cleared and data/blob URLs are dropped", () => {
    const chat = conversation({
      id: "c1",
      messages: [message("user", "hi")],
      turns: [{ id: "t1", role: "user", text: "ignored", createdAt: 1 }],
    });
    const image = conversation({
      id: "i1",
      kind: "image",
      turns: [
        {
          id: "t2",
          role: "user",
          prompt: "draw",
          createdAt: 2,
          referenceImages: [
            { url: "blob:x", fullUrl: "blob:http://x/1", name: "blob" },
            { url: "file:x", fullUrl: "data:image/png;base64,aaa", name: "data" },
            { url: "file:y", fullUrl: "https://example.com/y.png", name: "remote" },
          ],
        },
        {
          id: "t3",
          role: "assistant",
          createdAt: 3,
          files: [{ id: "img1", url: "file:1", mime: "image/png", bytes: 5 }],
        },
      ],
    });
    saveUnifiedConversations([chat, image], { chat: "c1", image: "i1", video: "v1" });
    const stored = JSON.parse(localStorage.getItem(UNIFIED_STORAGE_KEY) as string);
    expect(stored.activeByKind).toEqual({ chat: "c1", image: "i1", video: "v1" });
    expect(stored.conversations[0].turns).toEqual([]);
    const refs = stored.conversations[1].turns[0].referenceImages;
    expect(refs[0].fullUrl).toBeUndefined();
    expect(refs[1].fullUrl).toBeUndefined();
    expect(refs[2].fullUrl).toBe("https://example.com/y.png");
  });

  it("sanitizes media turns and rejects empty assistant turns", () => {
    expect(sanitizeMediaTurn({ role: "assistant", files: [] })).toBeNull();
    expect(sanitizeMediaTurn({ role: "bogus", text: "x" })).toBeNull();
    const turn = sanitizeMediaTurn({
      role: "user",
      text: "hello",
      createdAt: 4,
      referenceImages: [
        { url: "file:1", fullUrl: "data:image/png;base64,xx" },
        { url: "" },
      ],
      files: [{ id: "f1", url: "file:1", mime: "image/png", bytes: 3 }, { id: "bad" }],
    });
    expect(turn).toMatchObject({ role: "user", text: "hello", createdAt: 4 });
    expect(turn?.files).toHaveLength(1);
    expect(turn?.referenceImages).toEqual([{ url: "file:1", fullUrl: "data:image/png;base64,xx" }]);
  });
});

describe("media library", () => {
  const img1 = file("img-1", "image/png");
  const img2 = file("img-2", "image/jpeg");
  const vid1 = file("vid-1", "video/mp4");
  const turns: MediaTurn[] = [
    { id: "t1", role: "assistant", createdAt: 10, prompt: "cat", files: [img1], providerName: "P", modelId: "M" },
  ];
  const chat: Conversation = conversation({
    id: "c1",
    messages: [
      message("assistant", "made a video", { files: [vid1] }),
      message("assistant", "duplicate", { files: [img1] }),
    ],
  });
  const image = conversation({ id: "i1", kind: "image", turns });

  it("collects unique images/videos from turns and messages", () => {
    const items = collectMediaFromConversations([image, chat]);
    expect(items.map((item) => item.file.id).sort()).toEqual(["img-1", "vid-1"]);
    const imageItem = items.find((item) => item.file.id === "img-1");
    expect(imageItem).toMatchObject({ kind: "image", prompt: "cat", providerName: "P", modelId: "M" });
    const videoItem = items.find((item) => item.file.id === "vid-1");
    expect(videoItem).toMatchObject({ kind: "video", prompt: "made a video" });
    expect(collectMediaFromConversations([chat])).toHaveLength(2);
  });

  it("seeds from conversations, then reads stored items", () => {
    const seeded = loadMediaLibrary([chat, image]);
    expect(seeded.initialized).toBe(false);
    expect(seeded.items).toHaveLength(2);

    const saved: MediaLibraryItem[] = [
      { id: "lib1", kind: "image", file: img2, createdAt: 5, prompt: "saved" },
    ];
    saveMediaLibrary(saved);
    const loaded = loadMediaLibrary([chat]);
    expect(loaded.initialized).toBe(true);
    expect(loaded.items).toHaveLength(1);
    expect(loaded.items[0]).toMatchObject({ id: "lib1", kind: "image", prompt: "saved" });

    localStorage.setItem(MEDIA_LIBRARY_KEY, "not-json");
    expect(loadMediaLibrary([chat]).initialized).toBe(false);
  });

  it("derives file extensions and display names", () => {
    expect(mediaFileExt(file("a", "image/jpeg"))).toBe("jpg");
    expect(mediaFileExt(file("a", "video/quicktime"))).toBe("mov");
    expect(mediaFileExt(file("a", "image/png; charset=binary"))).toBe("png");
    expect(mediaFileExt(file("a", "application/octet-stream"))).toBe("octet-stream");
    expect(mediaFileExt(file("a", ""))).toBe("bin");
    expect(mediaFileDisplayName(file("1234567890", "image/png"))).toBe("Lume-12345678.png");
  });
});
