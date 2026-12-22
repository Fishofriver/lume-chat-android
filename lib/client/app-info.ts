/** Keep APP_VERSION in sync with package.json. */
export const APP_VERSION = "1.2.0";
export const DEBUG_STAGE = process.env.NEXT_PUBLIC_LUME_DEBUG_STAGE?.trim() ?? "";
export const APP_AUTHOR = "Fishofriver";
export const DEFAULT_UPDATE_SOURCE =
  "https://api.github.com/repos/Fishofriver/lume-chat-android/releases";

export const UPDATE_CHANNEL_OPTIONS = [
  { value: "stable", label: "正式版", hint: "只检测正式发布的版本" },
  { value: "beta", label: "预览版", hint: "包含 Beta 预发布版本" },
] as const;
