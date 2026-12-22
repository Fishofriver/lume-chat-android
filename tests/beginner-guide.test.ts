import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  BEGINNER_GUIDE_STORAGE_KEY,
  saveBeginnerGuideSeen,
  shouldShowBeginnerGuide,
} from "../lib/client/beginner-guide";

describe("beginner guide on fresh and upgraded installs", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });
  afterEach(() => {
    window.localStorage.clear();
  });

  it("waits for onboarding on a fresh install", () => {
    expect(shouldShowBeginnerGuide(false)).toBe(false);
    expect(shouldShowBeginnerGuide(true)).toBe(true);
  });

  it("shows once on upgrade even without a pending marker", () => {
    expect(shouldShowBeginnerGuide(true)).toBe(true);
    saveBeginnerGuideSeen();
    expect(shouldShowBeginnerGuide(true)).toBe(false);
  });

  it.each([false, true])("keeps legacy seen state with pending=%s", pending => {
    window.localStorage.setItem(BEGINNER_GUIDE_STORAGE_KEY, JSON.stringify({ pending, seen: true }));
    expect(shouldShowBeginnerGuide(true)).toBe(false);
  });

  it("recovers from malformed stored state", () => {
    window.localStorage.setItem(BEGINNER_GUIDE_STORAGE_KEY, "{bad json");
    expect(shouldShowBeginnerGuide(true)).toBe(true);
  });
});
