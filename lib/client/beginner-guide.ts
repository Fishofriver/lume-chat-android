/** Tracks the first-install, post-onboarding four-page quick-start guide. */
export const BEGINNER_GUIDE_STORAGE_KEY = "lume.beginner-guide.v1";

export interface BeginnerGuideState {
  /** Set after the first-install onboarding completes; cleared when the guide is closed/skipped. */
  pending: boolean;
  /** True once the guide has been shown or skipped, so it never comes back automatically. */
  seen: boolean;
}

function readState(): BeginnerGuideState {
  if (typeof window === "undefined") return { pending: false, seen: false };
  try {
    const raw = window.localStorage.getItem(BEGINNER_GUIDE_STORAGE_KEY);
    if (!raw) return { pending: false, seen: false };
    const value = JSON.parse(raw) as Partial<BeginnerGuideState> | null;
    return {
      pending: value?.pending === true,
      seen: value?.seen === true,
    };
  } catch {
    return { pending: false, seen: false };
  }
}

function writeState(state: BeginnerGuideState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(BEGINNER_GUIDE_STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* If storage is unavailable, the guide may appear again next launch. */
  }
}

export function hasPendingBeginnerGuide(): boolean {
  return readState().pending;
}

export function hasSeenBeginnerGuide(): boolean {
  return readState().seen;
}

/** Called only after the very first onboarding finishes (not when replaying it from settings). */
export function markBeginnerGuidePending(): void {
  const current = readState();
  if (current.seen) return;
  writeState({ pending: true, seen: false });
}

export function saveBeginnerGuideSeen(): void {
  writeState({ pending: false, seen: true });
}
