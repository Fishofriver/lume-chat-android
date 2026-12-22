export const BEGINNER_GUIDE_STORAGE_KEY = "lume.beginner-guide.v1";

/** Keep the legacy seen marker independent of the app version. */
export function shouldShowBeginnerGuide(onboardingCompleted: boolean): boolean {
  if (!onboardingCompleted) return false;
  try {
    return JSON.parse(window.localStorage.getItem(BEGINNER_GUIDE_STORAGE_KEY) ?? "null")?.seen !== true;
  } catch {
    return true;
  }
}

export function saveBeginnerGuideSeen(): void {
  try {
    window.localStorage.setItem(BEGINNER_GUIDE_STORAGE_KEY, JSON.stringify({ pending: false, seen: true }));
  } catch {
    /* The guide can still be dismissed for this session. */
  }
}
