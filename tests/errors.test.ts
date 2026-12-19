import { describe, expect, it } from "vitest";

import {
  friendlyHttpError,
  friendlyNetworkError,
  describeFriendlyError,
} from "@/lib/client/errors";

describe("friendly errors", () => {
  it("maps HTTP status codes to actionable messages", () => {
    expect(friendlyHttpError(401)).toContain("API Key");
    expect(friendlyHttpError(403)).toContain("API Key");
    expect(friendlyHttpError(404)).toContain("接口地址");
    expect(friendlyHttpError(404, undefined, "models")).toContain("模型列表");
    expect(friendlyHttpError(429)).toContain("限流");
    expect(friendlyHttpError(422, undefined, "media")).toContain("提示词");
    expect(friendlyHttpError(503)).toContain("暂时不可用");
    expect(friendlyHttpError(418)).toContain("HTTP 418");
  });

  it("maps network errors to friendly messages", () => {
    expect(friendlyNetworkError(new Error("Request timed out"))).toContain("超时");
    expect(friendlyNetworkError(new Error("SSL handshake failed"))).toContain("安全连接");
    expect(friendlyNetworkError(new Error("Unable to resolve host example.com"))).toContain(
      "无法解析",
    );
    expect(friendlyNetworkError(new Error("Failed to connect to /127.0.0.1"))).toContain(
      "无法连接",
    );
    expect(friendlyNetworkError(new Error("ECONNREFUSED"))).toContain("无法连接");
    expect(friendlyNetworkError(new Error("Network is unreachable"))).toContain("网络不可用");
    expect(friendlyNetworkError(new Error("something odd"))).toContain("网络请求失败");
  });

  it("does not echo sensitive details into primary messages", () => {
    const message = friendlyHttpError(401, "key sk-secret-123");
    expect(message).not.toContain("sk-secret-123");
    expect(message).toContain("服务商返回的信息已记录到诊断日志");
  });

  it("describes errors with a fallback", () => {
    expect(describeFriendlyError(new Error("real message"))).toBe("real message");
    expect(describeFriendlyError(null)).toBe("请求失败，请稍后重试。");
    expect(describeFriendlyError("", "自定义兜底")).toBe("自定义兜底");
  });
});
