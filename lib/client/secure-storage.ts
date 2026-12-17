import { Capacitor, registerPlugin } from "@capacitor/core";

interface LumeSecureStoragePlugin {
  setValue(options: { key: string; value: string }): Promise<void>;
  getValue(options: { key: string }): Promise<{ value?: string }>;
  removeValue(options: { key: string }): Promise<void>;
}

const SecureStorage = registerPlugin<LumeSecureStoragePlugin>("LumeSecureStorage");
const SESSION_PREFIX = "lume.secure.";

function sessionRead(key: string): string {
  try {
    return window.sessionStorage.getItem(SESSION_PREFIX + key) ?? "";
  } catch {
    return "";
  }
}

export async function getSecret(key: string): Promise<string> {
  if (!Capacitor.isNativePlatform()) return sessionRead(key);
  try {
    const result = await SecureStorage.getValue({ key });
    return typeof result.value === "string" ? result.value : "";
  } catch {
    return "";
  }
}

export async function setSecret(key: string, value: string): Promise<void> {
  if (!Capacitor.isNativePlatform()) {
    try {
      if (value) window.sessionStorage.setItem(SESSION_PREFIX + key, value);
      else window.sessionStorage.removeItem(SESSION_PREFIX + key);
    } catch {
      /* Browser preview: keys are only kept for this tab. */
    }
    return;
  }
  try {
    await SecureStorage.setValue({ key, value });
  } catch {
    throw new Error("保存 API Key 失败，请检查本机安全存储后重试。");
  }
}

export async function removeSecret(key: string): Promise<void> {
  if (!Capacitor.isNativePlatform()) {
    try {
      window.sessionStorage.removeItem(SESSION_PREFIX + key);
    } catch {
      /* Ignore. */
    }
    return;
  }
  try {
    await SecureStorage.removeValue({ key });
  } catch {
    throw new Error("删除 API Key 失败，请重试。");
  }
}
