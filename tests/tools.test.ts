import { describe, expect, it } from "vitest";

import {
  TOOL_NAMES,
  buildFallbackToolInstruction,
  buildToolSystemPrompt,
  describeToolCall,
  extractFallbackToolCalls,
  getToolDefinitions,
  getToolPermissionNeeds,
  isToolName,
  parseToolArguments,
  permissionCategoryOf,
} from "@/lib/client/tools";

describe("tool catalogue and permissions", () => {
  it("exposes the document, file and media tools", () => {
    const names = getToolDefinitions().map((tool) => tool.name);
    expect(names).toEqual(Object.values(TOOL_NAMES));
    expect(names).toContain("list_directory");
    expect(names).toContain("move_path");
    expect(names).toContain("copy_path");
    expect(names).toContain("generate_image");
    expect(names).toContain("generate_video");
    expect(names).toContain("create_document");
    expect(names).toContain("save_skill");
    expect(isToolName("write_text_file")).toBe(true);
    expect(isToolName("shell_exec")).toBe(false);
  });

  it("classifies read, write and permission-free tools", () => {
    expect(permissionCategoryOf("list_directory")).toBe("read");
    expect(permissionCategoryOf("read_text_file")).toBe("read");
    expect(permissionCategoryOf("search_files")).toBe("read");
    expect(permissionCategoryOf("write_text_file")).toBe("write");
    expect(permissionCategoryOf("create_directory")).toBe("write");
    expect(permissionCategoryOf("delete_path")).toBe("write");
    expect(permissionCategoryOf("rename_path")).toBe("write");
    expect(permissionCategoryOf("move_path")).toBe("write");
    expect(permissionCategoryOf("copy_path")).toBe("write");
    expect(permissionCategoryOf("generate_image")).toBe("none");
    expect(permissionCategoryOf("create_document")).toBe("none");
    expect(permissionCategoryOf("save_skill")).toBe("none");
    expect(permissionCategoryOf("unknown")).toBe("none");
  });

  it("parses tool arguments and rejects non-objects", () => {
    expect(parseToolArguments("")).toEqual({});
    expect(parseToolArguments(' {"a":1} ')).toEqual({ a: 1 });
    expect(() => parseToolArguments("[]")).toThrow("工具参数必须是 JSON 对象");
    expect(() => parseToolArguments("not json")).toThrow();
    expect(() => parseToolArguments("null")).toThrow("工具参数必须是 JSON 对象");
  });

  it("describes calls with title, detail and truncation", () => {
    expect(describeToolCall("list_directory", { directory: "Docs" })).toEqual({
      title: "查看目录",
      detail: "Docs",
    });
    expect(describeToolCall("write_text_file", { directory: "Docs", path: "a.txt" })).toEqual({
      title: "写入文件",
      detail: "Docs/a.txt",
    });
    expect(describeToolCall("generate_image", { prompt: "a cat" })).toEqual({
      title: "生成图片",
      detail: "a cat",
    });
    expect(describeToolCall("create_document", { format: "docx" })).toEqual({
      title: "生成文档",
      detail: "DOCX",
    });
    expect(describeToolCall("create_document", { format: "docx", save_path: "out/a.docx" })).toEqual({
      title: "生成文档",
      detail: "out/a.docx",
    });
    expect(describeToolCall("read_text_file", { path: "x".repeat(200) }).detail).toHaveLength(121);
    expect(describeToolCall("mystery_tool", {})).toEqual({ title: "mystery_tool", detail: "" });
    expect(describeToolCall("save_skill", { name: "周报助手" })).toEqual({
      title: "保存技能",
      detail: "周报助手",
    });
  });

  it("mentions saving skills in the tool system prompt and fallback instruction", () => {
    expect(buildToolSystemPrompt([])).toContain("save_skill");
    expect(buildToolSystemPrompt([])).toContain("技能");
    expect(buildFallbackToolInstruction([])).toContain("save_skill");
  });

  it("derives permission needs from tool arguments and save_directory", () => {
    expect(getToolPermissionNeeds("list_directory", { directory: "Docs" })).toEqual([
      { category: "read", directory: "Docs", label: "查看目录" },
    ]);
    expect(getToolPermissionNeeds("write_text_file", { directory: "Docs", path: "a.txt" })).toEqual([
      { category: "write", directory: "Docs", label: "写入文件" },
    ]);
    expect(getToolPermissionNeeds("write_text_file", { path: "a.txt" })).toEqual([]);
    expect(getToolPermissionNeeds("generate_image", { prompt: "cat", save_directory: "Docs" })).toEqual([
      { category: "write", directory: "Docs", label: "生成图片并保存" },
    ]);
    expect(getToolPermissionNeeds("generate_image", { prompt: "cat" })).toEqual([]);
    expect(getToolPermissionNeeds("create_document", { format: "pdf" })).toEqual([]);
  });
});

describe("tool prompts and fallback blocks", () => {
  it("lists authorized directories or instructs the model to ask for one", () => {
    const withDirs = buildToolSystemPrompt([
      { uri: "content://tree/a", name: "Docs", addedAt: 1 },
    ]);
    expect(withDirs).toContain("- Docs（content://tree/a）");
    expect(withDirs).toContain("已授权目录");
    const without = buildToolSystemPrompt([]);
    expect(without).toContain("当前还没有已授权目录");
    expect(without).toContain("权限与目录");
    expect(buildFallbackToolInstruction([])).toContain("<lume-tool>");
    expect(buildFallbackToolInstruction([])).toContain("list_directory");
  });

  it("extracts fallback calls from plain text and strips the markers", () => {
    const content = [
      "before",
      '<lume-tool>{"name":"list_directory","arguments":{"directory":"Docs"}}</lume-tool>',
      '<lume-tool>{"name":"write_text_file","arguments":"{\\"directory\\":\\"Docs\\",\\"path\\":\\"a.txt\\",\\"content\\":\\"hi\\"}"}</lume-tool>',
      "after",
    ].join("\n");
    const result = extractFallbackToolCalls(content);
    expect(result?.calls).toHaveLength(2);
    expect(result?.calls[0]).toMatchObject({ name: "list_directory", arguments: '{"directory":"Docs"}' });
    expect(result?.calls[1].name).toBe("write_text_file");
    expect(JSON.parse(result!.calls[1].arguments)).toEqual({
      directory: "Docs",
      path: "a.txt",
      content: "hi",
    });
    expect(result?.calls[0].id).toMatch(/^fallback-/);
    expect(result?.text).toBe("before\n\nafter");
  });

  it("ignores malformed, unknown and non-object fallback markers", () => {
    expect(extractFallbackToolCalls("no tools here")).toBeNull();
    expect(extractFallbackToolCalls('<lume-tool>{"name":"evil","arguments":{}}</lume-tool>')).toBeNull();
    expect(extractFallbackToolCalls('<lume-tool>{"name":"list_directory","arguments":[]}</lume-tool>')).toBeNull();
    expect(extractFallbackToolCalls('<lume-tool>{"name":"list_directory","arguments":"not json"}</lume-tool>')).toBeNull();
    expect(extractFallbackToolCalls("<lume-tool>{bad</lume-tool>")).toBeNull();
  });
});
