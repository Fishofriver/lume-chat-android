import type {
  AuthorizedDirectory,
  ChatFile,
  MediaFile,
  MediaModelsResponse,
  Settings,
} from "@/lib/types";
import { LumeFiles, fileUrlForPath } from "@/lib/client/files";
import { findAuthorizedDirectory } from "@/lib/client/directories";
import {
  normalizeExportStyle,
  renderExport,
  type ExportFormat,
} from "@/lib/client/export";
import { composeRichDocument, isRichComposeFormat } from "@/lib/client/rich-document";
import { startTaskNotification, stopTaskNotification } from "@/lib/client/shell";
import {
  generateImages,
  getVideoStatus,
  submitVideo,
} from "@/lib/client/media-service";
import {
  TOOL_NAMES,
  describeToolCall,
  parseToolArguments,
  type ToolPermissionCategory,
} from "@/lib/client/tools";

export interface ToolExecutionOutcome {
  ok: boolean;
  summary: string;
  resultText: string;
  error?: string;
  files?: ChatFile[];
  media?: Array<{
    kind: "image" | "video";
    file: MediaFile;
    prompt?: string;
    providerName?: string;
    modelId?: string;
  }>;
}

export interface ToolExecutionContext {
  callId: string;
  settings: Settings;
  directories: AuthorizedDirectory[];
  mediaModels: MediaModelsResponse | null;
  signal?: AbortSignal;
  /** Opens the editable save-skill confirmation; resolves after the user confirms or cancels. */
  requestSaveSkill?: (input: SaveSkillInput) => Promise<SaveSkillResult>;
}

export interface SaveSkillInput {
  name: string;
  description: string;
  keywords: string[];
  prompt: string;
}

export interface SaveSkillResult {
  ok: boolean;
  error?: string;
  name?: string;
}

const MAX_MODEL_TEXT_CHARS = 24000;
const VIDEO_POLL_MS = 5000;
const VIDEO_MAX_WAIT_MS = 20 * 60 * 1000;

function truncateText(text: string, maxChars = MAX_MODEL_TEXT_CHARS): string {
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars)}\n…（已截断，原文共 ${text.length} 字符）`;
}

function requireString(args: Record<string, unknown>, key: string): string {
  const value = args[key];
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`缺少参数 ${key}`);
  }
  return value.trim();
}

function optionalString(
  args: Record<string, unknown>,
  key: string,
): string | undefined {
  const value = args[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") return String(value);
  const trimmed = value.trim();
  return trimmed || undefined;
}

function optionalNumber(
  args: Record<string, unknown>,
  key: string,
): number | undefined {
  const value = args[key];
  if (value === undefined || value === null || value === "") return undefined;
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) throw new Error(`参数 ${key} 必须是数字`);
  return num;
}

function needsDirectory(
  directories: AuthorizedDirectory[],
  reference: string,
  toolName: string,
): AuthorizedDirectory {
  const directory = findAuthorizedDirectory(directories, reference);
  if (!directory) {
    throw new Error(
      `未找到已授权目录「${reference}」。请先在「设置 → 权限与目录」添加授权目录。`,
    );
  }
  return directory;
}

function toChatFile(
  callId: string,
  index: number,
  file: MediaFile,
  source: ChatFile["source"],
): ChatFile {
  const name = file.id.split("/").pop() || file.id;
  return {
    id: `${callId}-${index}`,
    url: file.url,
    name,
    mime: file.mime,
    bytes: file.bytes,
    source,
    nativeId: file.id,
  };
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

interface ResolvedMediaSelection {
  providerId: string;
  model: string;
}

function resolveMediaSelection(
  models: MediaModelsResponse | null,
  kind: "image" | "video",
): ResolvedMediaSelection {
  const key = kind === "image" ? "lume.media.prefs.image" : "lume.media.prefs.video";
  const providers = models?.providers ?? [];
  const exists = (providerId: string, model: string): boolean =>
    providers.some(
      (provider) =>
        provider.id === providerId &&
        provider.models.some((option) => option.id === model),
    );
  try {
    const raw = window.localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw) as {
        selection?: { providerId?: unknown; model?: unknown };
      };
      const providerId = parsed.selection?.providerId;
      const model = parsed.selection?.model;
      if (
        typeof providerId === "string" &&
        typeof model === "string" &&
        exists(providerId, model)
      ) {
        return { providerId, model };
      }
    }
  } catch {
    /* Fall back to model defaults. */
  }
  const fallback =
    kind === "image"
      ? models?.defaultImage ?? null
      : models?.defaultVideo ?? null;
  if (fallback && exists(fallback.providerId, fallback.model)) {
    return fallback;
  }
  throw new Error(
    kind === "image"
      ? "还没有可用的图片模型。请先在「设置 → 模型与服务商」配置服务商并在生图页面选择模型。"
      : "还没有可用的视频模型。请先在「设置 → 模型与服务商」配置服务商并在生视频页面选择模型。",
  );
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    const timer = window.setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function dedupePath(targetPath: string, fallbackName: string): string {
  const value = targetPath.trim();
  if (!value) return fallbackName;
  return value.endsWith("/") ? `${value}${fallbackName}` : value;
}

async function saveMediaToAuthorizedDirectory(
  args: Record<string, unknown>,
  directories: AuthorizedDirectory[],
  nativeId: string,
  mime: string,
): Promise<string | undefined> {
  const saveDirectory = optionalString(args, "save_directory");
  if (!saveDirectory) return undefined;
  const directory = needsDirectory(directories, saveDirectory, "save");
  const fallbackName = nativeId.split("/").pop() || "lume-file";
  const path = dedupePath(optionalString(args, "save_path") ?? "", fallbackName);
  const result = await LumeFiles.saveMediaToDirectory({
    id: nativeId,
    uri: directory.uri,
    path,
    mime,
  });
  return `${directory.name}/${result.path}`;
}

export async function executeToolCall(
  toolName: string,
  rawArguments: string,
  context: ToolExecutionContext,
): Promise<ToolExecutionOutcome> {
  const { callId, settings, directories, mediaModels, signal } = context;
  try {
    const args = parseToolArguments(rawArguments);
    let summary = describeToolCall(toolName, args).title;

    if (toolName === TOOL_NAMES.saveSkill) {
      if (!context.requestSaveSkill) {
        throw new Error("当前无法打开技能保存确认框。");
      }
      const name = typeof args.name === "string" ? args.name.trim() : "";
      const prompt = typeof args.prompt === "string" ? args.prompt.trim() : "";
      if (!name || !prompt) {
        throw new Error("技能名称和提示词不能为空。");
      }
      const description =
        typeof args.description === "string" ? args.description.trim() : "";
      const keywords = Array.isArray(args.keywords)
        ? args.keywords.filter(
            (item): item is string => typeof item === "string" && item.trim().length > 0,
          )
        : typeof args.keywords === "string"
          ? args.keywords.split(/[,，、\n]/).filter((item) => item.trim().length > 0)
          : [];
      const result = await context.requestSaveSkill({
        name,
        description,
        keywords,
        prompt,
      });
      if (!result.ok) {
        return {
          ok: false,
          summary: `保存技能 ${name}`,
          error: result.error ?? "用户未保存该技能。",
          resultText: `未保存技能「${name}」：${result.error ?? "用户取消了保存。"}`,
        };
      }
      const savedName = result.name ?? name;
      return {
        ok: true,
        summary: `保存技能 ${savedName}`,
        resultText: `已把「${savedName}」保存到技能库，并启用为当前对话的技能。`,
      };
    }

    if (toolName === TOOL_NAMES.listDirectory) {
      const directory = needsDirectory(
        directories,
        requireString(args, "directory"),
        toolName,
      );
      const result = await LumeFiles.listDirectory({
        uri: directory.uri,
        path: optionalString(args, "path"),
      });
      const entries = result.entries.slice(0, 200);
      const lines = entries.map((entry) =>
        entry.isDirectory
          ? `${entry.path}/`
          : `${entry.path} (${entry.size} bytes)`,
      );
      const text = lines.length
        ? `目录 ${directory.name}/${result.path || ""}：\n${lines.join("\n")}${
            result.entries.length > entries.length ? "\n…（条目过多，已截断）" : ""
          }`
        : `目录 ${directory.name}/${result.path || ""} 为空。`;
      return { ok: true, summary, resultText: text };
    }

    if (toolName === TOOL_NAMES.readTextFile) {
      const directory = needsDirectory(
        directories,
        requireString(args, "directory"),
        toolName,
      );
      const maxBytes = optionalNumber(args, "maxBytes");
      const result = await LumeFiles.readTextFile({
        uri: directory.uri,
        path: requireString(args, "path"),
        maxBytes,
      });
      summary = `读取 ${directory.name}/${result.path}`;
      return {
        ok: true,
        summary,
        resultText: `文件 ${directory.name}/${result.path}（${result.bytes} 字节${
          result.truncated ? "，已截断" : ""
        }）：\n${truncateText(result.text)}`,
      };
    }

    if (toolName === TOOL_NAMES.searchFiles) {
      const directory = needsDirectory(
        directories,
        requireString(args, "directory"),
        toolName,
      );
      const result = await LumeFiles.searchFiles({
        uri: directory.uri,
        query: optionalString(args, "query") ?? "",
        maxResults: optionalNumber(args, "maxResults"),
      });
      const lines = result.entries.map((entry) =>
        entry.isDirectory ? `${entry.path}/` : entry.path,
      );
      return {
        ok: true,
        summary,
        resultText: lines.length
          ? `在 ${directory.name} 中搜索到 ${result.entries.length} 项：\n${lines.join("\n")}${
              result.truncated ? "\n…（结果过多，已截断）" : ""
            }`
          : `在 ${directory.name} 中没有找到匹配的文件。`,
      };
    }

    if (toolName === TOOL_NAMES.writeTextFile) {
      const directory = needsDirectory(
        directories,
        requireString(args, "directory"),
        toolName,
      );
      const path = requireString(args, "path");
      const content = typeof args.content === "string" ? args.content : "";
      const result = await LumeFiles.writeTextFile({
        uri: directory.uri,
        path,
        content,
      });
      return {
        ok: true,
        summary: `写入 ${directory.name}/${result.path}`,
        resultText: `已写入 ${directory.name}/${result.path}（${result.bytes} 字节）。`,
      };
    }

    if (toolName === TOOL_NAMES.createDirectory) {
      const directory = needsDirectory(
        directories,
        requireString(args, "directory"),
        toolName,
      );
      const result = await LumeFiles.createDirectory({
        uri: directory.uri,
        path: requireString(args, "path"),
      });
      return {
        ok: true,
        summary: `创建 ${directory.name}/${result.path}`,
        resultText: result.existed
          ? `文件夹 ${directory.name}/${result.path} 已存在。`
          : `已创建文件夹 ${directory.name}/${result.path}。`,
      };
    }

    if (toolName === TOOL_NAMES.deletePath) {
      const directory = needsDirectory(
        directories,
        requireString(args, "directory"),
        toolName,
      );
      const result = await LumeFiles.deletePath({
        uri: directory.uri,
        path: requireString(args, "path"),
      });
      return {
        ok: true,
        summary: `删除 ${directory.name}/${result.path}`,
        resultText: `已删除 ${directory.name}/${result.path}。`,
      };
    }

    if (toolName === TOOL_NAMES.renamePath) {
      const directory = needsDirectory(
        directories,
        requireString(args, "directory"),
        toolName,
      );
      const result = await LumeFiles.renamePath({
        uri: directory.uri,
        path: requireString(args, "path"),
        newName: requireString(args, "newName"),
      });
      return {
        ok: true,
        summary: `重命名 ${directory.name}/${result.path}`,
        resultText: `已重命名为 ${directory.name}/${result.path}。`,
      };
    }

    if (toolName === TOOL_NAMES.movePath) {
      const directory = needsDirectory(
        directories,
        requireString(args, "directory"),
        toolName,
      );
      const result = await LumeFiles.movePath({
        uri: directory.uri,
        path: requireString(args, "path"),
        target: requireString(args, "target"),
      });
      return {
        ok: true,
        summary: `移动 ${directory.name}/${result.path}`,
        resultText: `已移动到 ${directory.name}/${result.path}。`,
      };
    }

    if (toolName === TOOL_NAMES.copyPath) {
      const directory = needsDirectory(
        directories,
        requireString(args, "directory"),
        toolName,
      );
      const result = await LumeFiles.copyPath({
        uri: directory.uri,
        path: requireString(args, "path"),
        target: requireString(args, "target"),
      });
      return {
        ok: true,
        summary: `复制 ${directory.name}/${result.path}`,
        resultText: `已复制到 ${directory.name}/${result.path}。`,
      };
    }

    if (toolName === TOOL_NAMES.generateImage) {
      const prompt = requireString(args, "prompt");
      const selection = resolveMediaSelection(mediaModels, "image");
      await startTaskNotification("Lume 正在生成图片", prompt.slice(0, 100));
      try {
        const result = await generateImages({
          providerId: selection.providerId,
          model: selection.model,
          prompt,
          n: 1,
          aspect: optionalString(args, "aspect"),
          signal,
          timeoutMs:
            typeof settings.imageTimeoutSec === "number"
              ? settings.imageTimeoutSec * 1000
              : undefined,
        });
        const files: ChatFile[] = [];
        const media: NonNullable<ToolExecutionOutcome["media"]> = [];
        for (let index = 0; index < result.files.length; index += 1) {
          const file = result.files[index];
          const chatFile = toChatFile(callId, index, file, "image");
          const savedPath = await saveMediaToAuthorizedDirectory(
            args,
            directories,
            file.id,
            file.mime,
          );
          files.push(chatFile);
          media.push({
            kind: "image",
            file,
            prompt,
            providerName: result.providerName,
            modelId: result.model,
          });
          if (savedPath) {
            return {
              ok: true,
              summary: `已生成图片并保存到 ${savedPath}`,
              resultText: `已使用 ${result.providerName}/${result.model} 生成图片（prompt: ${prompt}），并保存到授权目录 ${savedPath}。结果已显示在对话中。`,
              files,
              media,
            };
          }
        }
        return {
          ok: true,
          summary: `生成图片（${result.providerName}/${result.model}）`,
          resultText: `已使用 ${result.providerName}/${result.model} 生成 ${result.files.length} 张图片：${prompt}。结果已作为图片卡片显示在对话中，用户可直接查看和下载。`,
          files,
          media,
        };
      } finally {
        await stopTaskNotification();
      }
    }

    if (toolName === TOOL_NAMES.generateVideo) {
      const prompt = requireString(args, "prompt");
      const selection = resolveMediaSelection(mediaModels, "video");
      await startTaskNotification("Lume 正在生成视频", prompt.slice(0, 100));
      try {
        const submitted = await submitVideo({
          providerId: selection.providerId,
          model: selection.model,
          prompt,
          aspect: optionalString(args, "aspect"),
          duration: optionalNumber(args, "duration"),
          resolution: optionalString(args, "resolution"),
          signal,
        });
        const startedAt = Date.now();
        let status = await getVideoStatus({
          providerId: selection.providerId,
          model: selection.model,
          requestId: submitted.requestId,
          signal,
        });
        while (status.status === "pending" || status.status === "running") {
          if (Date.now() - startedAt > VIDEO_MAX_WAIT_MS) {
            throw new Error("视频生成等待超时。");
          }
          await sleep(VIDEO_POLL_MS, signal);
          status = await getVideoStatus({
            providerId: selection.providerId,
            model: selection.model,
            requestId: submitted.requestId,
            signal,
          });
        }
        if (status.status === "failed" || !status.file) {
          throw new Error(status.error || "视频生成失败。");
        }
        const file = status.file;
        const chatFile = toChatFile(callId, 0, file, "video");
        const savedPath = await saveMediaToAuthorizedDirectory(
          args,
          directories,
          file.id,
          file.mime,
        );
        const media: NonNullable<ToolExecutionOutcome["media"]> = [
          {
            kind: "video",
            file,
            prompt,
            providerName: submitted.providerName,
            modelId: submitted.model,
          },
        ];
        return {
          ok: true,
          summary: savedPath
            ? `已生成视频并保存到 ${savedPath}`
            : `生成视频（${submitted.providerName}/${submitted.model}）`,
          resultText: `已使用 ${submitted.providerName}/${submitted.model} 生成视频：${prompt}。${
            savedPath ? `已保存到授权目录 ${savedPath}。` : ""
          }结果已作为视频卡片显示在对话中，用户可直接播放和下载。`,
          files: [chatFile],
          media,
        };
      } finally {
        await stopTaskNotification();
      }
    }

    if (toolName === TOOL_NAMES.createDocument) {
      const format = requireString(args, "format") as ExportFormat;
      if (!["txt", "md", "docx", "xlsx", "pptx", "pdf", "csv"].includes(format)) {
        throw new Error(`不支持的文档格式：${format}`);
      }
      const rawStyle =
        args.style && typeof args.style === "object" && !Array.isArray(args.style)
          ? (args.style as Record<string, unknown>)
          : {};
      const style = normalizeExportStyle({
        titleAlign: rawStyle.titleAlign ?? rawStyle.title_align,
        bodyAlign: rawStyle.bodyAlign ?? rawStyle.body_align,
        fontFamily: rawStyle.fontFamily ?? rawStyle.font_family,
        fontSizePt: rawStyle.fontSizePt ?? rawStyle.font_size_pt,
        titleFontSizePt: rawStyle.titleFontSizePt ?? rawStyle.title_font_size_pt,
      });
      const enabled = Object.keys(style).length > 0;
      const hasRichDocument =
        Boolean(args.document) &&
        typeof args.document === "object" &&
        !Array.isArray(args.document);
      if (hasRichDocument && !isRichComposeFormat(format)) {
        throw new Error(
          `格式 ${format} 暂不支持 document 富排版，请改用 docx/pdf/xlsx/csv，或去掉 document 使用 content 简单导出`,
        );
      }
      await startTaskNotification("正在生成文档", hasRichDocument
        ? `${format.toUpperCase()} · LibreOffice 富排版`
        : enabled
          ? `${format.toUpperCase()} · 已应用自定义排版`
          : format.toUpperCase());
      try {
        const rendered = hasRichDocument && isRichComposeFormat(format)
          ? await composeRichDocument({
              format,
              title: optionalString(args, "title"),
              fileName: optionalString(args, "file_name"),
              spec: args.document,
            })
          : await renderExport({
              format,
              title: optionalString(args, "title"),
              fileName: optionalString(args, "file_name"),
              content: typeof args.content === "string" ? args.content : undefined,
              sheets: Array.isArray(args.sheets) ? (args.sheets as never) : undefined,
              slides: Array.isArray(args.slides) ? (args.slides as never) : undefined,
              style: enabled ? style : undefined,
            });
        const saved = await LumeFiles.saveGeneratedFileBase64({
          data: bytesToBase64(rendered.bytes),
          name: rendered.name,
          mime: rendered.mime,
        });
        const chatFile: ChatFile = {
          id: `${callId}-0`,
          url: fileUrlForPath(saved.path),
          name: rendered.name,
          mime: saved.mime,
          bytes: saved.bytes,
          source: "document",
          nativeId: saved.id,
        };
        const savedPath = await saveMediaToAuthorizedDirectory(
          args,
          directories,
          saved.id,
          saved.mime,
        );
        return {
          ok: true,
          summary: savedPath
            ? `生成 ${rendered.name} 并保存到 ${savedPath}`
            : `生成文档 ${rendered.name}`,
          resultText: `已在本机生成文档 ${rendered.name}（${rendered.mime}，${rendered.bytes.length} 字节）${
            hasRichDocument
              ? "，已应用 LibreOffice 富排版"
              : enabled
                ? "，已应用自定义排版样式"
                : ""
          }${savedPath ? `，并保存到授权目录 ${savedPath}` : ""}。文件卡片已显示在对话中，用户可预览/下载。`,
          files: [chatFile],
        };
      } finally {
        await stopTaskNotification();
      }
    }

    return {
      ok: false,
      summary,
      error: `未知工具：${toolName}`,
      resultText: `工具调用失败：未知工具 ${toolName}`,
    };
  } catch (error) {
    const cancelled =
      error instanceof DOMException && error.name === "AbortError";
    const message = cancelled
      ? "已取消"
      : error instanceof Error
        ? error.message
        : String(error);
    return {
      ok: false,
      summary: describeToolCall(toolName, {}).title,
      error: message,
      resultText: `工具调用${cancelled ? "已取消" : "失败"}：${message}`,
    };
  }
}

export type { ToolPermissionCategory };
