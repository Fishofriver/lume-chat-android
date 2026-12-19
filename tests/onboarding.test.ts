import { describe, expect, it } from "vitest";

import {
  ONBOARDING_STORAGE_KEY,
  ONBOARDING_VERSION,
  hasCompletedOnboarding,
  isOnboardingRecordValid,
  resetOnboarding,
  saveOnboardingCompleted,
} from "@/lib/client/onboarding";

describe("onboarding completion record", () => {
  it("is incomplete when nothing has been stored", () => {
    expect(hasCompletedOnboarding()).toBe(false);
  });

  it("stores a versioned completion marker and reports completion", () => {
    saveOnboardingCompleted(123456);
    expect(hasCompletedOnboarding()).toBe(true);
    expect(JSON.parse(localStorage.getItem(ONBOARDING_STORAGE_KEY) || "{}")).toEqual({
      version: ONBOARDING_VERSION,
      completedAt: 123456,
    });
  });

  it("rejects malformed, outdated or incomplete records", () => {
    expect(isOnboardingRecordValid(null)).toBe(false);
    expect(isOnboardingRecordValid("")).toBe(false);
    expect(isOnboardingRecordValid("not json")).toBe(false);
    expect(isOnboardingRecordValid(JSON.stringify({ version: 0, completedAt: 1 }))).toBe(false);
    expect(isOnboardingRecordValid(JSON.stringify({ version: ONBOARDING_VERSION }))).toBe(false);
    expect(
      isOnboardingRecordValid(JSON.stringify({ version: ONBOARDING_VERSION, completedAt: 0 })),
    ).toBe(false);
    expect(
      isOnboardingRecordValid(JSON.stringify({ version: ONBOARDING_VERSION, completedAt: 1 })),
    ).toBe(true);
  });

  it("ignores corrupt stored values and allows the guide to show again", () => {
    localStorage.setItem(ONBOARDING_STORAGE_KEY, JSON.stringify({ version: 99, completedAt: 1 }));
    expect(hasCompletedOnboarding()).toBe(false);
    saveOnboardingCompleted();
    expect(hasCompletedOnboarding()).toBe(true);
    resetOnboarding();
    expect(localStorage.getItem(ONBOARDING_STORAGE_KEY)).toBeNull();
    expect(hasCompletedOnboarding()).toBe(false);
  });
});
