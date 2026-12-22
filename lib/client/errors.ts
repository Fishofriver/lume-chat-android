/**
 * Human-friendly error messages shared by provider requests, media calls and
 * model-list queries. Keep raw upstream details out of the primary message so
 * API keys or provider responses never leak into the conversation UI.
 */
export type ErrorContext = "chat" | "media" | "models" | "generic";

export function friendlyHttpError(
  status: number,
  detail?: string,
  context: ErrorContext = "generic",
): string {
  const suffix = detail?.trim() ? " 服务商返回的信息已记录到诊断日志。" : "";
  if (status === 401 || status === 403) {
    return `服务商鉴权失败，请到「设置 → 服务商」检查 API Key 和接口地址。${suffix}`;
  }
  if (status === 404) {
    if (context === "models") return "该接口不支持模型列表，请手动填写模型 ID。";
    return "接口地址不存在或模型不可用，请检查服务商接口地址与模型 ID。";
  }
  if (status === 429) {
    return `请求过于频繁或服务商限流，请稍后重试。${suffix}`;
  }
  if (status === 400 || status === 422) {
    if (context === "media") {
      return `服务商拒绝了本次请求，请检查提示词、图片或参数。${suffix}`;
    }
    return `请求未被服务商接受，请检查模型参数或输入内容。${suffix}`;
  }
  if (status >= 500) {
    return `模型服务暂时不可用，请稍后重试。${suffix}`;
  }
  return `请求失败（HTTP ${status}），请稍后重试。`;
}

export function friendlyNetworkError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error ?? "");
  if (/timeout|timed out|ETIMEDOUT/i.test(message)) {
    return "请求超时，请检查网络或稍后重试。";
  }
  if (/SSL|Certificate|Handshake|TLS|certificate/i.test(message)) {
    return "安全连接失败，请检查网络环境、系统时间或代理证书。";
  }
  if (/UnknownHost|ENOTFOUND|Unable to resolve host|DNS/i.test(message)) {
    return "无法解析服务商地址，请检查网络连接和接口地址。";
  }
  if (
    /ConnectException|ECONNREFUSED|Failed to connect|Connection refused|refused/i.test(
      message,
    )
  ) {
    return "无法连接到服务商，请检查接口地址和网络。";
  }
  if (/No route|Network is unreachable|ENETUNREACH/i.test(message)) {
    return "网络不可用，请检查网络连接。";
  }
  return "网络请求失败，请检查网络后重试。";
}

export function describeFriendlyError(error: unknown, fallback = "请求失败，请稍后重试。"): string {
  if (error instanceof Error && error.message.trim()) return error.message.trim();
  if (typeof error === "string" && error.trim()) return error.trim();
  return fallback;
}

export class MediaError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "MediaError";
  }
}
