import { describe, expect, it } from "vitest";

import {
  AUDIT_KIND_LABELS,
  AUDIT_STORAGE_KEY,
  buildAuditReport,
  clearAuditLog,
  loadAuditLog,
  logAudit,
} from "@/lib/client/audit";

describe("audit log", () => {
  it("records newest entries first and trims details", () => {
    logAudit("permission", "first action", "allowed", "x".repeat(500));
    logAudit("directory", "second action", "info");
    const entries = loadAuditLog();
    expect(entries).toHaveLength(2);
    expect(entries[0].action).toBe("second action");
    expect(entries[0].kind).toBe("directory");
    expect(entries[1].action).toBe("first action");
    expect(entries[1].outcome).toBe("allowed");
    expect(entries[1].detail?.length).toBe(400);
  });

  it("ignores empty actions and persists across loads", () => {
    expect(logAudit("settings", "   ", "info")).toBeNull();
    logAudit("update", "下载更新", "info");
    const raw = window.localStorage.getItem(AUDIT_STORAGE_KEY);
    expect(raw).toContain("下载更新");
    expect(loadAuditLog()).toHaveLength(1);
  });

  it("builds a readable report with labels and clears the log", () => {
    logAudit("backup", "导出备份", "allowed", "backup.json");
    logAudit("permission", "拒绝工具访问", "denied");
    const report = buildAuditReport();
    expect(report).toContain("Lume 权限与操作审计日志");
    expect(report).toContain("记录数：2");
    expect(report).toContain("permission/denied 拒绝工具访问");
    expect(report).toContain("导出备份");
    expect(report).toContain("backup.json");
    clearAuditLog();
    expect(loadAuditLog()).toEqual([]);
    expect(buildAuditReport()).toContain("记录数：0");
  });

  it("recovers from malformed storage", () => {
    window.localStorage.setItem(AUDIT_STORAGE_KEY, "{bad json");
    expect(loadAuditLog()).toEqual([]);
    window.localStorage.setItem(AUDIT_STORAGE_KEY, JSON.stringify([null, { action: "" }, "x"]));
    expect(loadAuditLog()).toEqual([]);
  });
});
