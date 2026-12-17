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

interface LumeFilesPlugin {
  saveImageBase64(options: { data: string }): Promise<NativeMediaFile>;
  downloadMedia(options: {
    url: string;
    kind: "image" | "video";
    headers?: Record<string, string>;
    maxBytes?: number;
    timeoutMs?: number;
  }): Promise<NativeMediaFile>;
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
  readAttachmentBase64(options: { id: string }): Promise<ReadAttachmentResult>;
  extractVideoFrames(options: {
    id: string;
    maxFrames?: number;
  }): Promise<ExtractVideoFramesResult>;
  extractAudioWav(options: {
    id: string;
    maxSeconds?: number;
  }): Promise<ExtractAudioWavResult>;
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

export function toChatAttachment(file: NativePickedFile): ChatFile {
  return {
    id: file.id,
    url: fileUrlForPath(file.path),
    name: file.name,
    mime: file.mime,
    bytes: file.bytes,
  };
}
