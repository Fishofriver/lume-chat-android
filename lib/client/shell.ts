import { Capacitor, registerPlugin } from "@capacitor/core";

export type SystemSettingsSection = "app" | "battery" | "autostart" | "notifications";

interface LumeShellPlugin {
  setBackground(options: { dark: boolean }): Promise<void>;
  setDesktopMode(options: { desktop: boolean }): Promise<void>;
  getSystemGestureInsets(): Promise<{ left: number; right: number; top: number; bottom: number }>;
  openSystemSettings(options: { section: SystemSettingsSection }): Promise<{ opened: boolean }>;
  batteryOptimizationStatus(): Promise<{ ignoring: boolean; sdk: number }>;
  requestNotificationPermission(): Promise<{ granted: boolean }>;
  startTaskNotification(options: { title: string; text: string }): Promise<void>;
  stopTaskNotification(): Promise<void>;
}

const LumeShell = registerPlugin<LumeShellPlugin>("LumeShell");

export async function setShellBackground(dark: boolean): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  await LumeShell.setBackground({ dark });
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
