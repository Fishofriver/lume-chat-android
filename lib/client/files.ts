import { Capacitor, registerPlugin } from "@capacitor/core";

import type { ChatFile, MediaFile } from "@/lib/types";

export interface NativeMediaFile {
  id: string;
  path: string;
  mime: string;
  bytes: number;
}

export interface NativeMediaInfo {
  exists: boolean;
  mime?: string;
  bytes?: number;
  durationMs?: number | null;
}

export interface ReadMediaResult {
  base64: string;
  mime: string;
  bytes: number;
}

export interface SaveToDownloadsResult {
  location: string;
  uri?: string;
}

export interface NativePickedFile {
  id: string;
  name: string;
  mime: string;
  bytes: number;
  path: string;
}

export interface PickFilesResult {
  files: NativePickedFile[];
  selected: number;
  errors?: string[];
}

export interface ReadAttachmentResult {
  base64: string;
  mime: string;
  bytes: number;
}

export interface RenderedPdfPage {
  base64: string;
  width: number;
  height: number;
}

export interface RenderedPdfPages {
  pages: RenderedPdfPage[];
  totalPages: number;
  truncated: boolean;
}

export interface PdfRenderOptions {
  fontSize?: number;
  align?: "left" | "center" | "right";
  titleAlign?: "left" | "center" | "right";
}

export interface ShareFileResult {
  shared: boolean;
}

export interface DeleteGeneratedFileResult {
  deleted: boolean;
  bytes: number;
}

export interface CleanupMediaFilesResult {
  deleted: number;
  freedBytes: number;
}

export interface NativeVideoFrame {
  base64: string;
  mime: string;
  timestampMs: number;
}

export interface ExtractVideoFramesResult {
  frames: NativeVideoFrame[];
  durationMs?: number | null;
}

export interface ExtractAudioWavResult {
  base64: string;
  mime: string;
  bytes: number;
}

export interface PickedDirectory {
  uri: string;
  name: string;
}

export interface PersistedDirectory extends PickedDirectory {
  readable: boolean;
  writable: boolean;
}

export interface DirectoryEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  mime: string;
  size: number;
  modified: number;
}

export interface DirectoryListResult {
  path: string;
  entries: DirectoryEntry[];
}

export interface ReadTextFileResult {
  path: string;
  text: string;
  bytes: number;
  truncated: boolean;
}

export interface SearchFilesResult {
  entries: DirectoryEntry[];
  truncated: boolean;
}

interface LumeFilesPlugin {
  saveImageBase64(options: { data: string }): Promise<NativeMediaFile>;
  renderPdfBase64(options: {
    title?: string;
    content: string;
    fontSize?: number;
    align?: "left" | "center" | "right";
    titleAlign?: "left" | "center" | "right";
  }): Promise<{ base64: string; bytes: number }>;
  renderPdfPages(options: {
    data: string;
    maxPages?: number;
  }): Promise<RenderedPdfPages>;
  shareFile(options: { id: string }): Promise<ShareFileResult>;
  deleteGeneratedFile(options: { id: string }): Promise<DeleteGeneratedFileResult>;
  cleanupMediaFiles(options: {
    keepIds: string[];
  }): Promise<CleanupMediaFilesResult>;
  saveGeneratedFileBase64(options: {
    data: string;
    name: string;
    mime?: string;
  }): Promise<NativeMediaFile>;
  downloadMedia(options: {
    url: string;
    kind: "image" | "video";
    headers?: Record<string, string>;
    maxBytes?: number;
    timeoutMs?: number;
    requestId?: string;
  }): Promise<NativeMediaFile>;
  cancelMediaDownload(options: { requestId: string }): Promise<void>;
  mediaInfo(options: { id: string }): Promise<NativeMediaInfo>;
  readMediaBase64(options: { id: string }): Promise<ReadMediaResult>;
  saveToDownloads(options: {
    id: string;
    displayName?: string;
  }): Promise<SaveToDownloadsResult>;
  saveBase64ToDownloads(options: {
    base64: string;
    displayName: string;
    mime?: string;
  }): Promise<SaveToDownloadsResult>;
  pickFiles(options: { maxCount?: number }): Promise<PickFilesResult>;
  pickImages(options?: { maxCount?: number }): Promise<PickFilesResult>;
  takePhoto(): Promise<PickFilesResult>;
  readAttachmentBase64(options: { id: string }): Promise<ReadAttachmentResult>;
  extractVideoFrames(options: {
    id: string;
    maxFrames?: number;
  }): Promise<ExtractVideoFramesResult>;
  extractAudioWav(options: {
    id: string;
    maxSeconds?: number;
  }): Promise<ExtractAudioWavResult>;
  pickDirectory(): Promise<PickedDirectory>;
  persistedDirectories(): Promise<{ directories: PersistedDirectory[] }>;
  listDirectory(options: { uri: string; path?: string }): Promise<DirectoryListResult>;
  readTextFile(options: {
    uri: string;
    path: string;
    maxBytes?: number;
  }): Promise<ReadTextFileResult>;
  writeTextFile(options: {
    uri: string;
    path: string;
    content: string;
  }): Promise<{ path: string; bytes: number }>;
  writeBase64File(options: {
    uri: string;
    path: string;
    base64: string;
    mime?: string;
  }): Promise<{ path: string; bytes: number }>;
  createDirectory(options: {
    uri: string;
    path: string;
  }): Promise<{ path: string; existed: boolean }>;
  deletePath(options: { uri: string; path: string }): Promise<{ path: string }>;
  renamePath(options: {
    uri: string;
    path: string;
    newName: string;
  }): Promise<{ path: string; uri: string }>;
  copyPath(options: {
    uri: string;
    path: string;
    target: string;
  }): Promise<{ path: string; uri: string }>;
  movePath(options: {
    uri: string;
    path: string;
    target: string;
  }): Promise<{ path: string; uri: string }>;
  searchFiles(options: {
    uri: string;
    query?: string;
    maxResults?: number;
    maxDepth?: number;
  }): Promise<SearchFilesResult>;
  saveMediaToDirectory(options: {
    id: string;
    uri: string;
    path: string;
    mime?: string;
  }): Promise<{ path: string; bytes: number }>;
}

export const LumeFiles = registerPlugin<LumeFilesPlugin>("LumeFiles");

export function fileUrlForPath(path: string): string {
  const value = path.trim();
  if (!value) return "";
  if (value.startsWith("/") || value.startsWith("file://")) {
    return Capacitor.convertFileSrc(value);
  }
  return value;
}

export function toMediaFile(file: NativeMediaFile): MediaFile {
  return {
    id: file.id,
    url: fileUrlForPath(file.path),
    mime: file.mime,
    bytes: file.bytes,
  };
}

export async function readMediaDataUrl(id: string): Promise<string> {
  const data = await LumeFiles.readMediaBase64({ id });
  return `data:${data.mime};base64,${data.base64}`;
}

export async function readAnyFileBase64(id: string): Promise<ReadMediaResult> {
  const result = id.startsWith("up-")
    ? await LumeFiles.readAttachmentBase64({ id })
    : await LumeFiles.readMediaBase64({ id });
  return {
    base64: result.base64,
    mime: result.mime,
    bytes: result.bytes,
  };
}

export async function renderPdfPages(
  data: string,
  maxPages = 8,
): Promise<RenderedPdfPages> {
  return LumeFiles.renderPdfPages({ data, maxPages });
}

export async function shareNativeFile(id: string): Promise<ShareFileResult> {
  return LumeFiles.shareFile({ id });
}

export async function deleteNativeFile(
  id: string,
): Promise<DeleteGeneratedFileResult> {
  return LumeFiles.deleteGeneratedFile({ id });
}

export async function cleanupNativeMedia(
  keepIds: string[],
): Promise<CleanupMediaFilesResult> {
  return LumeFiles.cleanupMediaFiles({ keepIds });
}

export function isNativeRuntime(): boolean {
  return Capacitor.isNativePlatform();
}

export function toChatAttachment(file: NativePickedFile): ChatFile {
  return {
    id: file.id,
    url: fileUrlForPath(file.path),
    name: file.name,
    mime: file.mime,
    bytes: file.bytes,
  };
}
