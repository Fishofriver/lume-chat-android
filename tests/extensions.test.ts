import { describe, expect, it } from "vitest";

import {
  DEFAULT_PLUGIN_SOURCE_URL,
  RUNTIME_PLUGIN_ID,
  OFFICE_PLUGIN_ID,
  cachePluginIndex,
  comparePluginVersions,
  describeExtensionError,
  formatByteSize,
  getPluginIndexToken,
  isPluginActive,
  loadCachedPluginIndex,
  loadPluginSource,
  savePluginSource,
  setPluginIndexToken,
} from "@/lib/client/extensions";

describe("extension version and size helpers", () => {
  it("uses the shared runtime and office plugin ids", () => {
    expect(RUNTIME_PLUGIN_ID).toBe("lume.runtime.linux");
    expect(OFFICE_PLUGIN_ID).toBe("lume.office.libreoffice");
  });

  it("compares core versions numerically and orders pre-releases below stable", () => {
    expect(comparePluginVersions("1.0.0", "1.0")).toBe(0);
    expect(comparePluginVersions("v1.2.0", "1.1.9")).toBe(1);
    expect(comparePluginVersions("1.0.0", "1.0.0-beta.1")).toBe(1);
    expect(comparePluginVersions("1.0.0-beta.1", "1.0.0-beta.2")).toBe(-1);
    expect(comparePluginVersions("1.10.0", "1.9.0")).toBe(1);
  });

  it("formats byte sizes and error text", () => {
    expect(formatByteSize(0)).toBe("0 MB");
    expect(formatByteSize(512)).toBe("512 B");
    expect(formatByteSize(2048)).toBe("2 KB");
    expect(formatByteSize(78.4 * 1024 * 1024)).toBe("78.4 MB");
    expect(formatByteSize(2 * 1024 * 1024 * 1024)).toBe("2.00 GB");
    expect(describeExtensionError(new Error("Error: boom"))).toBe("boom");
    expect(describeExtensionError("")).toBe("操作失败");
  });

  it("treats missing or disabled plugin flags correctly", () => {
    expect(isPluginActive(null)).toBe(false);
    expect(isPluginActive(undefined)).toBe(false);
    expect(isPluginActive({})).toBe(true);
    expect(isPluginActive({ enabled: true })).toBe(true);
    expect(isPluginActive({ enabled: false })).toBe(false);
  });
});

describe("plugin index cache and source", () => {
  it("stores the index source URL", () => {
    expect(loadPluginSource()).toEqual({ url: DEFAULT_PLUGIN_SOURCE_URL });
    savePluginSource("  https://example.com/index.json  ");
    expect(loadPluginSource()).toEqual({ url: "https://example.com/index.json" });
    savePluginSource("");
    expect(loadPluginSource()).toEqual({ url: DEFAULT_PLUGIN_SOURCE_URL });
  });

  it("caches an index per URL and rejects mismatched or malformed cache", () => {
    const plugins = [
      {
        id: "lume.runtime.linux",
        name: "虚拟运行环境",
        version: "1.0.0",
        abi: "x86_64",
        type: "runtime",
        size: 100,
        sha256: "a".repeat(64),
      },
    ];
    cachePluginIndex("https://example.com/index.json", plugins, 42);
    expect(loadCachedPluginIndex("https://example.com/index.json")).toMatchObject({
      url: "https://example.com/index.json",
      fetchedAt: 42,
      plugins,
    });
    expect(loadCachedPluginIndex("https://other.example/index.json")).toBeNull();
    expect(loadCachedPluginIndex("")).not.toBeNull();
    localStorage.setItem("lume.plugins.index-cache.v1", "{}");
    expect(loadCachedPluginIndex("")).toBeNull();
  });

  it("round-trips the optional index token through secure storage", async () => {
    expect(await getPluginIndexToken()).toBe("");
    await setPluginIndexToken("secret-token");
    expect(await getPluginIndexToken()).toBe("secret-token");
    await setPluginIndexToken("   ");
    expect(await getPluginIndexToken()).toBe("");
  });
});
