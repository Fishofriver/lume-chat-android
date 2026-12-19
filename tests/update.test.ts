import { describe, expect, it } from "vitest";

import {
  compareVersions,
  isNewerVersion,
  loadUpdateInfo,
  parseUpdatePayload,
  saveUpdateInfo,
} from "@/lib/client/update";

describe("update version comparison", () => {
  it("compares core versions numerically", () => {
    expect(compareVersions("1.0.0", "1.0.0")).toBe(0);
    expect(compareVersions("v1.2.0", "1.1.9")).toBe(1);
    expect(compareVersions("1.0", "1.0.1")).toBe(-1);
    expect(compareVersions("1.10.0", "1.9.0")).toBe(1);
  });

  it("orders pre-releases below stable and numeric identifiers numerically", () => {
    expect(compareVersions("1.0.0", "1.0.0-beta.2")).toBe(1);
    expect(compareVersions("1.0.0-beta.10", "1.0.0-beta.2")).toBe(1);
    expect(compareVersions("1.0.0-alpha", "1.0.0-beta")).toBe(-1);
    expect(compareVersions("1.0.0-beta.1", "1.0.0-beta.1")).toBe(0);
    expect(isNewerVersion("2.0.0", "1.9.9")).toBe(true);
    expect(isNewerVersion("1.9.9", "2.0.0")).toBe(false);
  });
});

describe("parseUpdatePayload", () => {
  const source = "https://example.com/releases.json";
  const checkedAt = 123456;

  it("filters releases by channel and selects the newest stable", () => {
    const text = JSON.stringify([
      { tag_name: "v1.1.0-beta.1", prerelease: true, assets: [] },
      { tag_name: "v1.0.0", html_url: "https://example.com/v1.0.0" },
      {
        tag_name: "v1.2.0",
        body: "notes",
        assets: [
          { name: "notes.txt", browser_download_url: "https://example.com/notes.txt" },
          { name: "Lume.apk", browser_download_url: "https://example.com/Lume.apk" },
        ],
      },
    ]);
    const stable = parseUpdatePayload(text, source, checkedAt, "stable");
    expect(stable?.version).toBe("1.2.0");
    expect(stable?.url).toBe("https://example.com/Lume.apk");
    expect(stable?.notes).toBe("notes");
    expect(stable?.channel).toBe("stable");

    const beta = parseUpdatePayload(text, source, checkedAt, "beta");
    expect(beta?.version).toBe("1.2.0");
  });

  it("reads channel-keyed objects and rejects a prerelease on stable", () => {
    const text = JSON.stringify({
      channels: {
        stable: { version: "1.3.0", body: "stable notes", downloadUrl: "https://example.com/a.apk" },
        beta: { version: "1.4.0-beta.1", body: "beta notes" },
      },
    });
    expect(parseUpdatePayload(text, source, checkedAt, "stable")?.version).toBe("1.3.0");
    expect(parseUpdatePayload(text, source, checkedAt, "beta")?.version).toBe("1.4.0-beta.1");
    expect(parseUpdatePayload(text, source, checkedAt, "beta")?.channel).toBe("beta");

    const prereleaseOnly = JSON.stringify({ version: "2.0.0-beta.1", notes: "beta" });
    expect(parseUpdatePayload(prereleaseOnly, source, checkedAt, "stable")).toBeNull();
    expect(parseUpdatePayload(prereleaseOnly, source, checkedAt, "beta")?.version).toBe(
      "2.0.0-beta.1",
    );
  });

  it("accepts a plain version number and rejects malformed input", () => {
    expect(parseUpdatePayload("v1.5.0\n", source, checkedAt, "stable")?.version).toBe("1.5.0");
    expect(parseUpdatePayload("", source, checkedAt, "stable")).toBeNull();
    expect(parseUpdatePayload("not-a-version", source, checkedAt, "stable")).toBeNull();
    expect(parseUpdatePayload("{bad json", source, checkedAt, "stable")).toBeNull();
    expect(parseUpdatePayload("1.5.0-beta.1", source, checkedAt, "stable")).toBeNull();
  });

  it("reads APK size and sha256 digest from GitHub Release assets", () => {
    const digest = "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08";
    const text = JSON.stringify({
      tag_name: "v1.2.0",
      body: "release notes",
      assets: [
        { name: "Lume-Chat.apk", size: 123456, digest: `sha256:${digest}`, browser_download_url: "https://example.com/Lume-Chat.apk" },
      ],
    });
    const parsed = parseUpdatePayload(text, source, checkedAt, "stable");
    expect(parsed).toMatchObject({
      version: "1.2.0",
      fileName: "Lume-Chat.apk",
      size: 123456,
      sha256: digest,
    });
  });

  it("persists and restores update info", () => {
    saveUpdateInfo({
      version: "1.1.0",
      url: "https://example.com/Lume.apk",
      notes: "hello",
      source,
      checkedAt,
      channel: "stable",
    });
    expect(loadUpdateInfo()).toMatchObject({
      version: "1.1.0",
      channel: "stable",
      notes: "hello",
    });
    localStorage.setItem("lume.update.v1", "{bad");
    expect(loadUpdateInfo()).toBeNull();
  });
});
