import { describe, expect, it } from "vitest";

import {
  BACKUP_FORMAT,
  BACKUP_VERSION,
  buildBackup,
  parseBackup,
  serializeBackup,
} from "@/lib/client/backup";
import type { Conversation, Settings, Skill } from "@/lib/types";

const settings: Settings = {
  providerId: "mock",
  model: "mock-chat",
  reasoningEffort: "high",
  systemPrompt: "",
  theme: "system",
  desktopMode: false,
  contextWindowTokens: 65536,
  autoCompact: true,
  chatRetries: 2,
  fallbackProviderId: "mock",
  fallbackModel: "mock-chat-mini",
};

const conversation: Conversation = {
  id: "conv-1",
  kind: "chat",
  title: "备份测试",
  createdAt: 1,
  updatedAt: 2,
  archived: false,
  pinned: true,
  tags: ["重要", "工作"],
  summary: "更早内容的摘要",
  compactedCount: 2,
  messages: [
    {
      id: "m-1",
      role: "user",
      content: "你好",
      createdAt: 1,
      status: "done",
    },
  ],
  turns: [],
};

const skills: Skill[] = [
  {
    id: "skill-1",
    name: "测试技能",
    description: "自定义技能",
    prompt: "按要求回答",
    keywords: ["测试"],
    enabled: true,
    builtin: false,
    requiredPlugins: [],
    createdAt: 1,
    updatedAt: 2,
  },
];

describe("Lume backup", () => {
  it("migrates legacy medium in an imported backup without changing the file format", () => {
    const backup = buildBackup({ settings, conversations: [conversation], skills, activeByKind: { chat: "conv-1", image: "", video: "" } });
    const parsed = parseBackup(JSON.stringify({ ...backup, settings: { ...backup.settings, reasoningEffort: "medium" } }));
    expect(parsed.settings.reasoningEffort).toBe("low");
    expect(parsed.migratedReasoningEffort).toBe(true);
    expect(parsed.backup.version).toBe(BACKUP_VERSION);
    expect(parsed.backup).not.toHaveProperty("migratedReasoningEffort");
  });
  it("round-trips conversations, settings and skills", () => {
    const backup = buildBackup({
      conversations: [conversation],
      activeByKind: { chat: "conv-1", image: "", video: "" },
      settings,
      skills,
    });
    expect(backup.format).toBe(BACKUP_FORMAT);
    expect(backup.version).toBe(BACKUP_VERSION);
    expect(backup.conversations[0].pinned).toBe(true);
    expect(backup.conversations[0].tags).toEqual(["重要", "工作"]);
    expect(backup.conversations[0].summary).toBe("更早内容的摘要");

    const parsed = parseBackup(serializeBackup(backup));
    expect(parsed.conversations[0].title).toBe("备份测试");
    expect(parsed.conversations[0].messages).toHaveLength(1);
    expect(parsed.settings.contextWindowTokens).toBe(65536);
    expect(parsed.settings.fallbackModel).toBe("mock-chat-mini");
    expect(parsed.skills[0].name).toBe("测试技能");
    expect(parsed.activeByKind.chat).toBe("conv-1");
  });

  it("never contains provider API keys", () => {
    const text = serializeBackup(
      buildBackup({
        conversations: [conversation],
        activeByKind: { chat: "conv-1", image: "", video: "" },
        settings: { ...settings, providerApiKey: "should-not-leak" } as Settings,
        skills,
      }),
    );
    expect(text).not.toContain("should-not-leak");
  });

  it("rejects non-backup payloads and unsupported versions", () => {
    expect(() => parseBackup("not json")).toThrow();
    expect(() => parseBackup(JSON.stringify({ format: "other" }))).toThrow(
      "这不是 Lume 的备份文件。",
    );
    expect(() =>
      parseBackup(JSON.stringify({ format: BACKUP_FORMAT, version: 99 })),
    ).toThrow("备份文件版本不受支持。");
  });
});
