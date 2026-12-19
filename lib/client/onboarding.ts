export const ONBOARDING_STORAGE_KEY = "lume.onboarding.v1";
export const ONBOARDING_VERSION = 1;

export interface OnboardingRecord {
  version: number;
  completedAt: number;
}

function parseRecord(raw: string | null | undefined): OnboardingRecord | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<OnboardingRecord> | null;
    if (!value || typeof value !== "object") return null;
    if (value.version !== ONBOARDING_VERSION) return null;
    if (typeof value.completedAt !== "number" || !Number.isFinite(value.completedAt) || value.completedAt <= 0) {
      return null;
    }
    return { version: ONBOARDING_VERSION, completedAt: value.completedAt };
  } catch {
    return null;
  }
}

export function isOnboardingRecordValid(raw: string | null | undefined): boolean {
  return parseRecord(raw) !== null;
}

export function hasCompletedOnboarding(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return isOnboardingRecordValid(window.localStorage.getItem(ONBOARDING_STORAGE_KEY));
  } catch {
    return false;
  }
}

export function saveOnboardingCompleted(now: number = Date.now()): void {
  if (typeof window === "undefined") return;
  const record: OnboardingRecord = { version: ONBOARDING_VERSION, completedAt: now };
  try {
    window.localStorage.setItem(ONBOARDING_STORAGE_KEY, JSON.stringify(record));
  } catch {
    /* If storage is unavailable, the guide will appear again next launch. */
  }
}

export function resetOnboarding(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(ONBOARDING_STORAGE_KEY);
  } catch {
    /* Ignore. */
  }
}
