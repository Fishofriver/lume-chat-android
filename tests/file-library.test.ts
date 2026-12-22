import { describe, expect, it } from "vitest";

import {
  FILE_LIBRARY_STORAGE_KEY,
  buildFileLibrary,
  fileInputsChanged,
  inheritFileIdentity,
  fileExtension,
  fileLibraryKind,
  fileLibraryStats,
  filterFileLibrary,
  loadFileLibrary,
  removeFileLibraryItem,
  saveFileLibrary,
  upsertFileLibraryItems,
  type FileLibraryItem,
} from "@/lib/client/file-library";
import type { Conversation, MediaLibraryItem } from "@/lib/types";

function makeItem(overrides: Partial<FileLibraryItem> = {}): FileLibraryItem {
  return {
    id: "gen-1.docx",
    nativeId: "gen-1.docx",
    name: "周报.docx",
    mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    bytes: 1200,
    url: "http://localhost/generated/gen-1.docx",
    source: "chat",
    kind: "document",
    createdAt: 100,
    ...overrides,
  };
}

describe("file library helpers", () => {
  it("classifies files by mime and extension", () => {
    expect(fileExtension("Report.Final.DOCX?raw=1")).toBe("docx");
    expect(fileLibraryKind("", "photo.png")).toBe("image");
    expect(fileLibraryKind("video/mp4", "vid-1.mp4")).toBe("video");
    expect(fileLibraryKind("audio/mpeg", "voice.mp3")).toBe("audio");
    expect(fileLibraryKind("", "notes.md")).toBe("document");
    expect(fileLibraryKind("application/pdf", "paper.pdf")).toBe("document");
    expect(fileLibraryKind("application/octet-stream", "archive.bin")).toBe("other");
  });

  it("merges conversations, attachments and media library without duplicates", () => {
    const conversation: Conversation = {
      id: "conv-1",
      kind: "chat",
      title: "周报讨论",
      createdAt: 1,
      updatedAt: 2,
      messages: [
        {
          id: "msg-1",
          role: "user",
          content: "看附件",
          createdAt: 10,
          attachments: [
            {
              id: "up-1.pdf",
              url: "http://localhost/up-1.pdf",
              name: "材料.pdf",
              mime: "application/pdf",
              bytes: 500,
              nativeId: "up-1.pdf",
            },
          ],
        },
        {
          id: "msg-2",
          role: "assistant",
          content: "好了",
          createdAt: 20,
          files: [
            {
              id: "gen-1.docx",
              url: "http://localhost/gen-1.docx",
              name: "周报.docx",
              mime: "application/msword",
              bytes: 1200,
              nativeId: "gen-1.docx",
            },
          ],
        },
      ],
      turns: [
        {
          id: "turn-1",
          role: "assistant",
          createdAt: 30,
          prompt: "一只橘猫",
          providerName: "Mock",
          modelId: "gpt-image-2",
          files: [
            {
              id: "img-1.png",
              url: "http://localhost/img-1.png",
              mime: "image/png",
              bytes: 800,
            },
          ],
        },
      ],
    };
    const media: MediaLibraryItem[] = [
      {
        id: "lib-1",
        kind: "image",
        file: {
          id: "img-1.png",
          url: "http://localhost/img-1.png",
          mime: "image/png",
          bytes: 800,
        },
        prompt: "一只橘猫",
        providerName: "Mock",
        modelId: "gpt-image-2",
        conversationId: "conv-1",
        createdAt: 30,
      },
    ];
    const stored = [makeItem()];
    const items = buildFileLibrary([conversation], media, stored);
    expect(items).toHaveLength(3);
    const image = items.find((item) => item.id === "img-1.png");
    expect(image).toMatchObject({
      source: "chat",
      conversationTitle: "周报讨论",
      prompt: "一只橘猫",
      providerName: "Mock",
    });
    const attachment = items.find((item) => item.id === "up-1.pdf");
    expect(attachment).toMatchObject({ source: "attachment", name: "材料.pdf" });
    const document = items.find((item) => item.id === "gen-1.docx");
    expect(document).toMatchObject({ source: "chat", name: "周报.docx" });
  });

  it("keeps stored-only files and sorts newest first", () => {
    const stored = [makeItem({ id: "old.txt", createdAt: 5 })];
    const items = buildFileLibrary([], [], stored);
    expect(items).toHaveLength(1);
    expect(items[0].source).toBe("chat");
  });

  it("filters by query, kind, source and sorts", () => {
    const items = [
      makeItem({ id: "a", name: "周报.docx", bytes: 100, createdAt: 1 }),
      makeItem({
        id: "b",
        name: "猫.png",
        kind: "image",
        source: "media",
        bytes: 900,
        createdAt: 3,
        prompt: "橘猫",
      }),
      makeItem({
        id: "c",
        name: "附件.pdf",
        kind: "document",
        source: "attachment",
        bytes: 400,
        createdAt: 2,
      }),
    ];
    expect(filterFileLibrary(items, { query: "橘猫" })).toHaveLength(1);
    expect(filterFileLibrary(items, { kind: "image" })[0].id).toBe("b");
    expect(filterFileLibrary(items, { source: "attachment" })[0].id).toBe("c");
    expect(filterFileLibrary(items, { sort: "largest" }).map((item) => item.id)).toEqual([
      "b",
      "c",
      "a",
    ]);
    expect(filterFileLibrary(items, { sort: "oldest" }).map((item) => item.id)).toEqual([
      "a",
      "c",
      "b",
    ]);
    expect(fileLibraryStats(items)).toMatchObject({
      count: 3,
      bytes: 1400,
      byKind: {
        image: { count: 1, bytes: 900 },
        document: { count: 2, bytes: 500 },
      },
    });
  });

  it("upserts, removes and persists sanitized items", () => {
    const first = makeItem({ id: "gen-1.docx", name: "一稿" });
    const updated = makeItem({ id: "gen-1.docx", name: "二稿" });
    const merged = upsertFileLibraryItems([first], [updated]);
    expect(merged).toHaveLength(1);
    expect(merged[0].name).toBe("二稿");
    expect(removeFileLibraryItem(merged, "gen-1.docx")).toHaveLength(0);

    saveFileLibrary([first, { bad: true } as unknown as FileLibraryItem]);
    const loaded = loadFileLibrary();
    expect(loaded).toHaveLength(1);
    expect(loaded[0].id).toBe("gen-1.docx");

    window.localStorage.setItem(FILE_LIBRARY_STORAGE_KEY, "not-json");
    expect(loadFileLibrary()).toEqual([]);
  });
});

describe("file index invalidation", () => {
  it("skips text deltas while detecting title, attachment and removal changes", () => {
    const message = { id: "m", role: "user" as const, createdAt: 1, content: "a" };
    const chat: Conversation = {
      id: "a", kind: "chat", messages: [message], turns: [], title: "A", createdAt: 1, updatedAt: 1,
    };
    const streamed = { ...chat, messages: [{ ...message, content: "ab" }] };
    inheritFileIdentity(chat, streamed);
    expect(fileInputsChanged([chat], [streamed])).toBe(false);
    const file = { id: "f", name: "test.txt", url: "file", mime: "text/plain", bytes: 1 };
    const attached = { ...chat, messages: [{ ...message, attachments: [file] }] };
    expect(fileInputsChanged([streamed], [attached])).toBe(true);
    expect(fileInputsChanged([attached], [{ ...attached, title: "B" }])).toBe(true);
    expect(fileInputsChanged([attached], [chat])).toBe(true);
    expect(fileInputsChanged([attached], [])).toBe(true);
  });
});
