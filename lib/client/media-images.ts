import { LumeFiles, readMediaDataUrl, toMediaFile } from "@/lib/client/files";
import type { MediaFile } from "@/lib/types";

export interface UploadedImage {
  id: string;
  name: string;
  dataUrl: string;
  bytes: number;
  thumbnail?: string;
}

export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("读取文件失败。"));
    reader.readAsDataURL(file);
  });
}

export async function createImageThumbnail(dataUrl: string, maxEdge = 64): Promise<string | undefined> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => {
      try {
        const scale = Math.min(1, maxEdge / Math.max(image.naturalWidth, image.naturalHeight));
        const width = Math.max(1, Math.round(image.naturalWidth * scale));
        const height = Math.max(1, Math.round(image.naturalHeight * scale));
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d");
        if (!context) {
          resolve(undefined);
          return;
        }
        context.fillStyle = "#fff";
        context.fillRect(0, 0, width, height);
        context.drawImage(image, 0, 0, width, height);
        const webp = canvas.toDataURL("image/webp", 0.55);
        const jpeg = canvas.toDataURL("image/jpeg", 0.55);
        resolve(webp.length <= jpeg.length ? webp : jpeg);
      } catch {
        resolve(undefined);
      }
    };
    image.onerror = () => resolve(undefined);
    image.src = dataUrl;
  });
}

export async function uploadReferenceOriginal(image: UploadedImage): Promise<string | undefined> {
  try {
    const saved = await LumeFiles.saveImageBase64({ data: image.dataUrl });
    return toMediaFile(saved).url;
  } catch {
    return undefined;
  }
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  return fileToDataUrl(new File([blob], "reference", { type: blob.type || "image/png" }));
}

async function urlToDataUrl(url: string, signal?: AbortSignal): Promise<string> {
  const response = await fetch(url, { cache: "no-store", signal });
  if (!response.ok) throw new Error("读取图片失败。");
  return blobToDataUrl(await response.blob());
}

export async function generatedImageDataUrl(file: MediaFile, signal?: AbortSignal): Promise<string> {
  try {
    return await readMediaDataUrl(file.id);
  } catch {
    /* Fall back to fetching the display URL (useful for non-native fallbacks). */
  }
  return urlToDataUrl(file.url, signal);
}
