import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  getReleaseHighlights,
  loadLastSeenVersion,
  resolveWhatsNew,
  saveLastSeenVersion,
  WHATS_NEW_STORAGE_KEY,
} from "../lib/client/whats-new";

describe("what's new after app updates", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });
  afterEach(() => {
    window.localStorage.clear();
  });

  it("shows one combined v1.2.0 entry after upgrading from v1.1.1 or a development build", () => {
    for (const previous of ["1.1.1", "1.1.2"]) {
      const notes = resolveWhatsNew(previous, true, "1.2.0");
      expect(notes.map((entry) => entry.version)).toEqual(["1.2.0"]);
      expect(notes[0].title).toBe("从 v1.1.1 到 v1.2.0");
      expect(notes[0].highlights.join(" ")).not.toMatch(/Stage\d|BasePic/);
    }
  });

  it("shows release notes once after D3 and writes the stable version key", () => {
    window.localStorage.setItem("lume.whats-new.version", "1.1.1");
    window.localStorage.setItem("lume.whats-new.version.1.2.0.Stage9", "1.2.0");
    expect(resolveWhatsNew(loadLastSeenVersion(), true).map(note => note.version)).toEqual(["1.2.0"]);
    saveLastSeenVersion();
    expect(resolveWhatsNew(loadLastSeenVersion(), true)).toEqual([]);
    expect(window.localStorage.getItem("lume.whats-new.version")).toBe("1.2.0");
  });

  it("keeps opt-in debug notes separate from the stable version key", async () => {
    vi.stubEnv("NEXT_PUBLIC_LUME_DEBUG_STAGE", "Stage9");
    vi.resetModules();
    try {
      const debug = await import("../lib/client/whats-new");
      window.localStorage.setItem("lume.whats-new.version", "1.2.0");
      expect(debug.loadLastSeenVersion()).toBeNull();
      debug.saveLastSeenVersion();
      expect(debug.resolveWhatsNew(debug.loadLastSeenVersion(), true)).toEqual([]);
      expect(debug.WHATS_NEW_STORAGE_KEY).toBe("lume.whats-new.version.1.2.0.Stage9");
    } finally {
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });

  it("never shows update notes to a fresh install before onboarding completes", () => {
    expect(resolveWhatsNew(null, false, "1.1.1")).toEqual([]);
  });

  it("shows notes to an existing user upgrading without a stored version", () => {
    const notes = resolveWhatsNew(null, true, "1.1.1");
    expect(notes.map((entry) => entry.version)).toEqual(["1.1.1"]);
    expect(notes[0].highlights.length).toBeGreaterThan(0);
  });

  it("shows notes for an upgrade and not when the same version was already seen", () => {
    expect(resolveWhatsNew("1.1.0", true, "1.1.1").map((entry) => entry.version)).toEqual(["1.1.1"]);
    expect(resolveWhatsNew("1.1.1", true, "1.1.1")).toEqual([]);
    expect(resolveWhatsNew("v1.1.1", true, "1.1.1")).toEqual([]);
  });

  it("does not show notes for a downgrade and handles malformed stored versions", () => {
    expect(resolveWhatsNew("2.0.0", true, "1.1.1")).toEqual([]);
    expect(resolveWhatsNew("not-a-version", true, "1.1.1").map((entry) => entry.version)).toEqual(["1.1.1"]);
    expect(getReleaseHighlights(null, "1.1.1")).toHaveLength(1);
  });

  it("persists and normalizes the last seen version", () => {
    expect(loadLastSeenVersion()).toBeNull();
    saveLastSeenVersion("v1.1.1");
    expect(window.localStorage.getItem(WHATS_NEW_STORAGE_KEY)).toBe("1.1.1");
    expect(loadLastSeenVersion()).toBe("1.1.1");
  });
});
