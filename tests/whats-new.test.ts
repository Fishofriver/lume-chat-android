import { afterEach, beforeEach, describe, expect, it } from "vitest";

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
