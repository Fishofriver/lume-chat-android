export type MediaAssistMode = "image" | "video";

/** Legacy key used by the interim shared switch; read only for migration. */
const MEDIA_ASSIST_STORAGE_KEY = "lume.media.prompt-assist.v1";
const MODE_PREF_KEYS: Record<MediaAssistMode, string> = {
  image: "lume.media.prefs.image",
  video: "lume.media.prefs.video",
};

type MediaAssistListener = (mode: MediaAssistMode, enabled: boolean) => void;

const listeners = new Set<MediaAssistListener>();

function storageAvailable(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function writeModePrefAssist(mode: MediaAssistMode, enabled: boolean): void {
  const key = MODE_PREF_KEYS[mode];
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) {
      window.localStorage.setItem(key, JSON.stringify({ assist: enabled }));
      return;
    }
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) {
      window.localStorage.setItem(key, JSON.stringify({ assist: enabled }));
      return;
    }
    window.localStorage.setItem(key, JSON.stringify({ ...parsed, assist: enabled }));
  } catch {
    /* Preference persistence is best-effort. */
  }
}

/**
 * Whether the selected media mode should first rewrite the user's request with
 * the selected chat model. Image and video keep independent switches; each is
 * mirrored between the media studio checkbox and its settings switch.
 */
export function loadMediaPromptAssist(mode: MediaAssistMode): boolean {
  if (!storageAvailable()) return true;
  try {
    const raw = window.localStorage.getItem(MODE_PREF_KEYS[mode]);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (isRecord(parsed) && typeof parsed.assist === "boolean") return parsed.assist;
    }
    // Migrate from the interim shared key once per mode.
    const shared = window.localStorage.getItem(MEDIA_ASSIST_STORAGE_KEY);
    if (shared === "true" || shared === "false") {
      const enabled = shared === "true";
      writeModePrefAssist(mode, enabled);
      return enabled;
    }
  } catch {
    /* Fall through to the default when storage is unavailable or corrupt. */
  }
  return true;
}

export function saveMediaPromptAssist(mode: MediaAssistMode, enabled: boolean): void {
  if (!storageAvailable()) return;
  writeModePrefAssist(mode, enabled);
  for (const listener of listeners) listener(mode, enabled);
}

export function subscribeMediaPromptAssist(listener: MediaAssistListener): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === MEDIA_ASSIST_STORAGE_KEY) {
      listener("image", loadMediaPromptAssist("image"));
      listener("video", loadMediaPromptAssist("video"));
      return;
    }
    for (const mode of ["image", "video"] as const) {
      if (event.key === MODE_PREF_KEYS[mode]) listener(mode, loadMediaPromptAssist(mode));
    }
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
