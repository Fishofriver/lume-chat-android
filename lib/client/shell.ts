import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import type { Theme } from "@/lib/types";

export type SystemSettingsSection = "app" | "battery" | "autostart" | "notifications" | "install";

export interface UpdateProgress {
  phase: "downloading" | "verifying" | "done" | "error" | string;
  received?: number;
  total?: number;
  percent?: number;
  fileName?: string;
  filePath?: string;
  bytes?: number;
  sha256?: string;
  verified?: boolean;
  error?: string;
}

export interface UpdateDownloadResult {
  ok: boolean;
  fileName: string;
  filePath: string;
  bytes: number;
  sha256: string;
  verified: boolean;
}

export interface LaunchAction {
  type: "none" | "share" | "new_chat" | "files" | "settings" | "plugins" | string;
  text?: string;
}

interface LumeShellPlugin {
  setBackground(options: { dark: boolean; theme: Theme }): Promise<void>;
  getLaunchAnimation(): Promise<{ enabled: boolean }>;
  setLaunchAnimation(options: { enabled: boolean }): Promise<void>;
  setDesktopMode(options: { desktop: boolean }): Promise<void>;
  getSystemGestureInsets(): Promise<{ left: number; right: number; top: number; bottom: number }>;
  openSystemSettings(options: { section: SystemSettingsSection }): Promise<{ opened: boolean }>;
  batteryOptimizationStatus(): Promise<{ ignoring: boolean; sdk: number }>;
  requestIgnoreBatteryOptimization(): Promise<{ ignoring: boolean; requested: boolean }>;
  requestNotificationPermission(): Promise<{ granted: boolean }>;
  notificationPermissionStatus(): Promise<{ granted: boolean; sdk: number }>;
  startTaskNotification(options: { title: string; text: string }): Promise<void>;
  stopTaskNotification(): Promise<void>;
  downloadUpdate(options: {
    url: string;
    fileName?: string;
    sha256?: string;
    expectedBytes?: number;
  }): Promise<UpdateDownloadResult>;
  cancelUpdateDownload(): Promise<{ cancelled: boolean }>;
  installUpdate(options: { filePath: string }): Promise<{ needsPermission: boolean; started?: boolean }>;
  consumeLaunchAction(): Promise<LaunchAction>;
  speakText(options: { text: string }): Promise<{ speaking: boolean }>;
  stopSpeaking(): Promise<{ speaking: boolean }>;
  addListener(
    eventName: "updateProgress",
    listener: (data: UpdateProgress) => void,
  ): Promise<PluginListenerHandle>;
}

const LumeShell = registerPlugin<LumeShellPlugin>("LumeShell");

export async function setShellBackground(dark: boolean, theme: Theme): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  await LumeShell.setBackground({ dark, theme });
}

export async function getLaunchAnimation(): Promise<boolean | null> {
  if (Capacitor.getPlatform() !== "android") return null;
  try {
    return (await LumeShell.getLaunchAnimation()).enabled;
  } catch {
    // Older native builds do not expose the launch preference.
    return null;
  }
}

export async function setLaunchAnimation(enabled: boolean): Promise<void> {
  await LumeShell.setLaunchAnimation({ enabled });
}

export async function setShellDesktopMode(desktop: boolean): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await LumeShell.setDesktopMode({ desktop });
  } catch {
    /* Old shell builds keep the default zoom behaviour. */
  }
}

export async function getSystemGestureInsets(): Promise<{
  left: number;
  right: number;
  top: number;
  bottom: number;
}> {
  if (!Capacitor.isNativePlatform()) {
    return { left: 0, right: 0, top: 0, bottom: 0 };
  }
  try {
    const insets = await LumeShell.getSystemGestureInsets();
    return {
      left: Number(insets?.left) || 0,
      right: Number(insets?.right) || 0,
      top: Number(insets?.top) || 0,
      bottom: Number(insets?.bottom) || 0,
    };
  } catch {
    return { left: 0, right: 0, top: 0, bottom: 0 };
  }
}

export async function openSystemSettings(section: SystemSettingsSection): Promise<void> {
  if (!Capacitor.isNativePlatform()) {
    throw new Error("请在 Lume App 中打开系统设置。");
  }
  await LumeShell.openSystemSettings({ section });
}

export async function getBatteryOptimizationStatus(): Promise<{ ignoring: boolean; sdk: number }> {
  if (!Capacitor.isNativePlatform()) return { ignoring: true, sdk: 0 };
  return LumeShell.batteryOptimizationStatus();
}

export async function requestNotificationPermission(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  const result = await LumeShell.requestNotificationPermission();
  return Boolean(result.granted);
}

export async function getNotificationPermissionStatus(): Promise<{ granted: boolean; sdk: number }> {
  if (!Capacitor.isNativePlatform()) return { granted: false, sdk: 0 };
  try {
    const result = await LumeShell.notificationPermissionStatus();
    return { granted: Boolean(result?.granted), sdk: Number(result?.sdk) || 0 };
  } catch {
    return { granted: false, sdk: 0 };
  }
}

export async function requestBatteryOptimizationExemption(): Promise<{ ignoring: boolean; requested: boolean }> {
  if (!Capacitor.isNativePlatform()) return { ignoring: true, requested: false };
  try {
    const result = await LumeShell.requestIgnoreBatteryOptimization();
    return { ignoring: Boolean(result?.ignoring), requested: Boolean(result?.requested) };
  } catch {
    return { ignoring: false, requested: false };
  }
}

export async function startTaskNotification(title: string, text: string): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await LumeShell.startTaskNotification({ title, text });
  } catch {
    /* The generation should keep working even if the notification cannot start. */
  }
}

export async function stopTaskNotification(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await LumeShell.stopTaskNotification();
  } catch {
    /* Ignore. */
  }
}

export async function downloadUpdate(options: {
  url: string;
  fileName?: string;
  sha256?: string;
  expectedBytes?: number;
}): Promise<UpdateDownloadResult> {
  if (!Capacitor.isNativePlatform()) {
    throw new Error("应用内下载更新需要在 Lume App 中进行。");
  }
  return LumeShell.downloadUpdate(options);
}

export async function cancelUpdateDownload(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await LumeShell.cancelUpdateDownload();
  } catch {
    /* ignore */
  }
}

export async function installUpdate(
  filePath: string,
): Promise<{ needsPermission: boolean; started?: boolean }> {
  if (!Capacitor.isNativePlatform()) {
    throw new Error("安装更新需要在 Lume App 中进行。");
  }
  return LumeShell.installUpdate({ filePath });
}

export async function addUpdateProgressListener(
  listener: (data: UpdateProgress) => void,
): Promise<PluginListenerHandle | null> {
  if (!Capacitor.isNativePlatform()) return null;
  try {
    return await LumeShell.addListener("updateProgress", listener);
  } catch {
    return null;
  }
}

export async function consumeLaunchAction(): Promise<LaunchAction> {
  if (!Capacitor.isNativePlatform()) return { type: "none" };
  try {
    const action = await LumeShell.consumeLaunchAction();
    return {
      type: action?.type || "none",
      text: typeof action?.text === "string" ? action.text : undefined,
    };
  } catch {
    return { type: "none" };
  }
}

export async function speakText(text: string): Promise<boolean> {
  if (!Capacitor.isNativePlatform() || !text.trim()) return false;
  try {
    const result = await LumeShell.speakText({ text: text.trim().slice(0, 60000) });
    return Boolean(result?.speaking);
  } catch {
    return false;
  }
}

export async function stopSpeaking(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await LumeShell.stopSpeaking();
  } catch {
    /* ignore */
  }
}
