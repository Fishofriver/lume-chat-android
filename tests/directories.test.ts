import { describe, expect, it } from "vitest";

import {
  DIRECTORIES_STORAGE_KEY,
  checkAuthorizedDirectories,
  findAuthorizedDirectory,
  loadAuthorizedDirectories,
  pickAuthorizedDirectory,
  removeAuthorizedDirectory,
  saveAuthorizedDirectories,
} from "@/lib/client/directories";

describe("authorized directories", () => {
  it("loads valid entries and ignores malformed records", () => {
    localStorage.setItem(
      DIRECTORIES_STORAGE_KEY,
      JSON.stringify([
        { uri: "content://tree/a", name: "Docs", addedAt: 5 },
        { uri: "content://tree/b", name: "Pictures" },
        { uri: 1, name: "bad" },
        null,
        "bad",
      ]),
    );
    const list = loadAuthorizedDirectories();
    expect(list).toHaveLength(2);
    expect(list[0]).toEqual({ uri: "content://tree/a", name: "Docs", addedAt: 5 });
    expect(typeof list[1].addedAt).toBe("number");
  });

  it("saves and removes directories by uri", () => {
    saveAuthorizedDirectories([{ uri: "u1", name: "A", addedAt: 1 }]);
    expect(loadAuthorizedDirectories()).toHaveLength(1);
    const remaining = removeAuthorizedDirectory("u1");
    expect(remaining).toEqual([]);
    expect(loadAuthorizedDirectories()).toEqual([]);
  });

  it("finds by uri, exact name, case-insensitive name and defaults to first", () => {
    const list = [
      { uri: "u1", name: "Docs", addedAt: 1 },
      { uri: "u2", name: "Pictures", addedAt: 2 },
    ];
    expect(findAuthorizedDirectory(list, "u2")?.name).toBe("Pictures");
    expect(findAuthorizedDirectory(list, "Docs")?.uri).toBe("u1");
    expect(findAuthorizedDirectory(list, "pictures")?.uri).toBe("u2");
    expect(findAuthorizedDirectory(list, "")?.uri).toBe("u1");
    expect(findAuthorizedDirectory(list, "missing")).toBeUndefined();
  });

  it("handles browser mode: picking fails and stored directories are invalid", async () => {
    saveAuthorizedDirectories([{ uri: "u1", name: "A", addedAt: 1 }]);
    await expect(pickAuthorizedDirectory()).rejects.toThrow("浏览器预览无法选择本机目录");
    await expect(checkAuthorizedDirectories()).resolves.toEqual({
      valid: [],
      invalid: [{ uri: "u1", name: "A", addedAt: 1 }],
    });
  });
});
