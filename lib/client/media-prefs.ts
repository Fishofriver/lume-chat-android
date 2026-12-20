const MEDIA_ASSIST_STORAGE_KEY = "lume.media.prompt-assist.v1";
const MODE_PREF_KEYS = ["lume.media.prefs.image", "lume.media.prefs.video"] as const;

type MediaAssistListener = (enabled: boolean) => void;

const listeners = new Set<MediaAssistListener>();

function storageAvailable(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function writeModePrefAssist(enabled: boolean): void {
  for (const key of MODE_PREF_KEYS) {
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) continue;
      const parsed: unknown = JSON.parse(raw);
      if (!isRecord(parsed)) continue;
      window.localStorage.setItem(key, JSON.stringify({ ...parsed, assist: enabled }));
    } catch {
      /* Keep the shared key authoritative even if a legacy pref is corrupt. */
    }
  }
}

/**
 * Whether image/video generation should first rewrite the user's request with
 * the selected chat model. Shared by the media studio checkbox and the
 * settings switch so both stay in sync across screens and restarts.
 */
export function loadMediaPromptAssist(): boolean {
  if (!storageAvailable()) return true;
  try {
    const raw = window.localStorage.getItem(MEDIA_ASSIST_STORAGE_KEY);
    if (raw === "true") return true;
    if (raw === "false") return false;
    // First run after upgrading from the old per-mode preference: migrate it.
    for (const key of MODE_PREF_KEYS) {
      const legacyRaw = window.localStorage.getItem(key);
      if (!legacyRaw) continue;
      const parsed: unknown = JSON.parse(legacyRaw);
      if (!isRecord(parsed) || typeof parsed.assist !== "boolean") continue;
      window.localStorage.setItem(MEDIA_ASSIST_STORAGE_KEY, String(parsed.assist));
      writeModePrefAssist(parsed.assist);
      return parsed.assist;
    }
  } catch {
    /* Fall through to the default when storage is unavailable or corrupt. */
  }
  return true;
}

export function saveMediaPromptAssist(enabled: boolean): void {
  if (!storageAvailable()) return;
  try {
    window.localStorage.setItem(MEDIA_ASSIST_STORAGE_KEY, String(enabled));
    writeModePrefAssist(enabled);
  } catch {
    /* Preference persistence is best-effort. */
  }
  for (const listener of listeners) listener(enabled);
}

export function subscribeMediaPromptAssist(listener: MediaAssistListener): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === MEDIA_ASSIST_STORAGE_KEY) listener(loadMediaPromptAssist());
  };
  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("storage", onStorage);
  }
  return () => {
    listeners.delete(listener);
    if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
      window.removeEventListener("storage", onStorage);
    }
  };
}

export { MEDIA_ASSIST_STORAGE_KEY };
