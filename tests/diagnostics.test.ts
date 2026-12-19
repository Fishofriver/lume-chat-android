import { describe, expect, it } from "vitest";

import {
  buildDiagnosticReport,
  loadDiagnostics,
  logDiagnostic,
} from "@/lib/client/diagnostics";

describe("diagnostics", () => {
  it("keeps recent entries and redacts API keys, tokens and data URLs", () => {
    logDiagnostic("info", "model", "switch", "Authorization: Bearer secret-token-123");
    logDiagnostic(
      "error",
      "chat",
      "request failed with sk-abcdef1234567890",
      "https://example.test/v1?api_key=super-secret-token\nBearer xai-abcdef1234567890\ndata:image/png;base64," +
        "A".repeat(200),
    );
    const entries = loadDiagnostics();
    expect(entries).toHaveLength(2);
    const report = buildDiagnosticReport();
    expect(report).toContain("Lume 诊断日志");
    expect(report).toContain("[error] [chat]");
    expect(report).not.toContain("secret-token-123");
    expect(report).not.toContain("sk-abcdef1234567890");
    expect(report).not.toContain("xai-abcdef1234567890");
    expect(report).not.toContain("super-secret-token");
    expect(report).not.toContain("AAAAAAAAAA");
  });
});
