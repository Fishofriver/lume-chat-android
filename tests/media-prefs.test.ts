import { describe, expect, it, vi } from "vitest";

import {
  MEDIA_ASSIST_STORAGE_KEY,
  loadMediaPromptAssist,
  saveMediaPromptAssist,
  subscribeMediaPromptAssist,
} from "@/lib/client/media-prefs";

describe("media prompt assist preferences", () => {
  it("defaults to enabled", () => {
    expect(loadMediaPromptAssist()).toBe(true);
  });

  it("persists the shared key and notifies subscribers", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeMediaPromptAssist(listener);
    saveMediaPromptAssist(false);
    expect(loadMediaPromptAssist()).toBe(false);
    expect(localStorage.getItem(MEDIA_ASSIST_STORAGE_KEY)).toBe("false");
    expect(listener).toHaveBeenLastCalledWith(false);
    unsubscribe();
    saveMediaPromptAssist(true);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("syncs legacy per-mode preferences", () => {
    localStorage.setItem("lume.media.prefs.image", JSON.stringify({ selection: "a", assist: true }));
    localStorage.setItem("lume.media.prefs.video", JSON.stringify({ selection: "b", assist: true }));
    saveMediaPromptAssist(false);
    expect(JSON.parse(localStorage.getItem("lume.media.prefs.image") || "{}").assist).toBe(false);
    expect(JSON.parse(localStorage.getItem("lume.media.prefs.video") || "{}").assist).toBe(false);
    expect(JSON.parse(localStorage.getItem("lume.media.prefs.image") || "{}").selection).toBe("a");
  });

  it("migrates the old per-mode preference when no shared key exists", () => {
    localStorage.setItem("lume.media.prefs.image", JSON.stringify({ assist: false }));
    localStorage.setItem("lume.media.prefs.video", JSON.stringify({ assist: true }));
    expect(loadMediaPromptAssist()).toBe(false);
    expect(localStorage.getItem(MEDIA_ASSIST_STORAGE_KEY)).toBe("false");
    expect(JSON.parse(localStorage.getItem("lume.media.prefs.video") || "{}").assist).toBe(false);
  });

  it("ignores corrupt legacy values", () => {
    localStorage.setItem("lume.media.prefs.image", "not json");
    expect(loadMediaPromptAssist()).toBe(true);
  });
});
