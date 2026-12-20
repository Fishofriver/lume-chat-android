import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  BEGINNER_GUIDE_STORAGE_KEY,
  hasPendingBeginnerGuide,
  hasSeenBeginnerGuide,
  markBeginnerGuidePending,
  saveBeginnerGuideSeen,
} from "../lib/client/beginner-guide";

describe("first-install beginner guide state", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });
  afterEach(() => {
    window.localStorage.clear();
  });

  it("starts unseen and not pending on a fresh install", () => {
    expect(hasPendingBeginnerGuide()).toBe(false);
    expect(hasSeenBeginnerGuide()).toBe(false);
  });

  it("becomes pending after first onboarding and clears when skipped or closed", () => {
    markBeginnerGuidePending();
    expect(hasPendingBeginnerGuide()).toBe(true);
    expect(hasSeenBeginnerGuide()).toBe(false);
    saveBeginnerGuideSeen();
    expect(hasPendingBeginnerGuide()).toBe(false);
    expect(hasSeenBeginnerGuide()).toBe(true);
  });

  it("never becomes pending again once seen (including replaying onboarding)", () => {
    saveBeginnerGuideSeen();
    markBeginnerGuidePending();
    expect(hasPendingBeginnerGuide()).toBe(false);
    expect(hasSeenBeginnerGuide()).toBe(true);
  });

  it("recovers from malformed stored state", () => {
    window.localStorage.setItem(BEGINNER_GUIDE_STORAGE_KEY, "{bad json");
    expect(hasPendingBeginnerGuide()).toBe(false);
    expect(hasSeenBeginnerGuide()).toBe(false);
  });
});
