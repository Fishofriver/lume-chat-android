import { describe, expect, it, vi } from "vitest";

import {
  MEDIA_ASSIST_STORAGE_KEY,
  loadMediaPromptAssist,
  saveMediaPromptAssist,
  subscribeMediaPromptAssist,
} from "@/lib/client/media-prefs";

describe("media prompt assist preferences", () => {
  it("defaults to enabled for both modes", () => {
    expect(loadMediaPromptAssist("image")).toBe(true);
    expect(loadMediaPromptAssist("video")).toBe(true);
  });

  it("persists image and video switches independently", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeMediaPromptAssist(listener);
    saveMediaPromptAssist("image", false);
    expect(loadMediaPromptAssist("image")).toBe(false);
    expect(loadMediaPromptAssist("video")).toBe(true);
    expect(JSON.parse(localStorage.getItem("lume.media.prefs.image") || "{}").assist).toBe(false);
    expect(listener).toHaveBeenLastCalledWith("image", false);
    expect(listener).toHaveBeenCalledTimes(1);

    saveMediaPromptAssist("video", false);
    expect(loadMediaPromptAssist("image")).toBe(false);
    expect(loadMediaPromptAssist("video")).toBe(false);
    expect(listener).toHaveBeenLastCalledWith("video", false);
    unsubscribe();
    saveMediaPromptAssist("video", true);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("preserves other per-mode preferences", () => {
    localStorage.setItem("lume.media.prefs.image", JSON.stringify({ selection: "a", assist: true }));
    saveMediaPromptAssist("image", false);
    const parsed = JSON.parse(localStorage.getItem("lume.media.prefs.image") || "{}");
    expect(parsed.assist).toBe(false);
    expect(parsed.selection).toBe("a");
    expect(localStorage.getItem("lume.media.prefs.video")).toBeNull();
  });

  it("migrates the interim shared key independently per mode", () => {
    localStorage.setItem(MEDIA_ASSIST_STORAGE_KEY, "false");
    expect(loadMediaPromptAssist("image")).toBe(false);
    expect(loadMediaPromptAssist("video")).toBe(false);
    expect(JSON.parse(localStorage.getItem("lume.media.prefs.image") || "{}").assist).toBe(false);
    expect(JSON.parse(localStorage.getItem("lume.media.prefs.video") || "{}").assist).toBe(false);
  });

  it("ignores corrupt values", () => {
    localStorage.setItem("lume.media.prefs.image", "not json");
    expect(loadMediaPromptAssist("image")).toBe(true);
  });
});
