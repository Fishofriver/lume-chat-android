import { registerPlugin, type PluginListenerHandle } from "@capacitor/core";

import { newId } from "@/lib/client/storage";

export interface NativeStreamResult {
  chunkCount?: number;
  ok: boolean;
  status?: number;
  error?: string;
  cancelled?: boolean;
}

export interface NativeJsonResult {
  ok: boolean;
  status?: number;
  body?: string;
  error?: string;
  cancelled?: boolean;
}

export interface StreamChunkEvent {
  requestId: string;
  text: string;
}

interface LumeHttpPlugin {
  postStream(options: {
    url: string;
    headers?: Record<string, string>;
    body: string;
    requestId: string;
    timeoutMs?: number;
  }): Promise<NativeStreamResult>;
  postJson(options: {
    url: string;
    headers?: Record<string, string>;
    body: string;
    requestId?: string;
    timeoutMs?: number;
    direct?: boolean;
  }): Promise<NativeJsonResult>;
  getJson(options: {
    url: string;
    headers?: Record<string, string>;
    requestId?: string;
    timeoutMs?: number;
    direct?: boolean;
  }): Promise<NativeJsonResult>;
  postMultipart(options: {
    url: string;
    headers?: Record<string, string>;
    fields?: Record<string, string>;
    fileBase64?: string;
    fileName?: string;
    fileMime?: string;
    /** Defaults to "file" for existing multipart callers. */
    fileField?: "file" | "input_reference" | "image";
    requestId?: string;
    timeoutMs?: number;
    direct?: boolean;
  }): Promise<NativeJsonResult>;
  cancel(options: { requestId: string }): Promise<void>;
  addListener(
    eventName: "streamChunk",
    listener: (event: StreamChunkEvent) => void,
  ): Promise<PluginListenerHandle>;
}

export const LumeHttp = registerPlugin<LumeHttpPlugin>("LumeHttp");

export function newRequestId(prefix: string): string {
  return `${prefix}-${newId()}`;
}
