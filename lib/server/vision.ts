import "server-only";

import { isChatModel } from "@/lib/media-catalog";
import { listProviderConfigs, type ProviderModel, type StoredProvider } from "@/lib/server/providers";
import { extractFullText, providerAuthHeaders } from "@/lib/server/upstream";

export interface VisionImage {
  mime: string;
  base64: string;
}

export interface VisionChoice {
  provider: StoredProvider;
  model: ProviderModel;
}

const VISION_ID_PATTERN =
  /(?:^|[\/_.-])(?:gpt-4o|gpt-4\.1|gpt-4\.5|gpt-5|gpt-6|grok-3|grok-4|qwen[^/]*vl|qwen3-omni|gemini|claude-(?:3|4)|glm-[^/]*v|pixtral|llava|vision)/i;

const VISION_PRIORITY: RegExp[] = [
  /Qwen3-VL-32B-Instruct/i,
  /Qwen3-VL-8B-Instruct/i,
  /Qwen3-VL/i,
  /Qwen3-Omni/i,
  /gpt-6/i,
  /gpt-5/i,
  /gpt-4o/i,
  /gpt-4\.1/i,
  /grok-4/i,
  /grok-3/i,
  /gemini/i,
  /claude-(?:3|4)/i,
  /vision/i,
];

export function isVisionModelId(id: string): boolean {
  return isChatModel(id) && VISION_ID_PATTERN.test(id);
}

function currentVisionChoice(
  providerId: string | undefined,
  modelId: string | undefined,
): VisionChoice | null {
  if (!providerId || !modelId || !isVisionModelId(modelId)) return null;
  const provider = listProviderConfigs().find((item) => item.id === providerId);
  if (!provider || provider.apiStyle !== "chat" || !provider.apiKey.trim()) return null;
  const model = provider.models.find((item) => item.id === modelId);
  return model ? { provider, model } : null;
}

/**
 * Find a chat model that can understand images. A Qwen-VL model is preferred
 * when present; otherwise the current vision model (if any) is the fallback.
 */
export function findVisionChoice(
  currentProviderId: string | undefined,
  currentModelId: string | undefined,
  options: { preferCurrent?: boolean } = {},
): VisionChoice | null {
  if (options.preferCurrent) {
    const current = currentVisionChoice(currentProviderId, currentModelId);
    if (current) return current;
  }
  const providers = listProviderConfigs().filter(
    (provider) => provider.apiStyle === "chat" && provider.apiKey.trim(),
  );
  for (const pattern of VISION_PRIORITY) {
    for (const provider of providers) {
      const model = provider.models.find(
        (item) =>
          pattern.test(item.id) &&
          isChatModel(item.id) &&
          VISION_ID_PATTERN.test(item.id),
      );
      if (model) return { provider, model };
    }
  }
  return currentVisionChoice(currentProviderId, currentModelId);
}

function parseVisionText(body: unknown): string {
  const text = extractFullText(body, "chat").trim();
  if (!text) {
    const record = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
    const error = record.error;
    if (error && typeof error === "object" && typeof (error as Record<string, unknown>).message === "string") {
      throw new Error((error as Record<string, unknown>).message as string);
    }
    throw new Error("视觉模型没有返回描述。");
  }
  return text;
}

export async function describeImages(
  choice: VisionChoice,
  images: VisionImage[],
  instruction: string,
  signal?: AbortSignal,
): Promise<string> {
  if (choice.provider.apiStyle !== "chat") {
    throw new Error("视觉模型接口类型不支持图片分析。");
  }
  const content = [
    { type: "text", text: instruction },
    ...images.map((image) => ({
      type: "image_url",
      image_url: { url: `data:${image.mime};base64,${image.base64}` },
    })),
  ];
  const timeout = AbortSignal.timeout(120_000);
  const active = signal ? AbortSignal.any([signal, timeout]) : timeout;
  let response: Response;
  try {
    response = await fetch(`${choice.provider.baseUrl.replace(/\/+$/, "")}/chat/completions`, {
      method: "POST",
      headers: {
        ...providerAuthHeaders(choice.provider.apiKey, "chat"),
        "Content-Type": "application/json",
        Accept: "application/json",
        "User-Agent": "lume-chat/1.0",
      },
      body: JSON.stringify({
        model: choice.model.id,
        stream: false,
        temperature: 0.2,
        max_tokens: 1400,
        messages: [{ role: "user", content }],
      }),
      signal: active,
      cache: "no-store",
    });
  } catch (error) {
    if (signal?.aborted) throw new Error("图片分析已取消。");
    if (timeout.aborted) throw new Error("视觉模型响应超时。");
    throw new Error("视觉模型连接失败。");
  }
  if (!response.ok) {
    throw new Error(`视觉模型拒绝了请求（${response.status}）。`);
  }
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new Error("视觉模型返回了无法识别的内容。");
  }
  return parseVisionText(body).slice(0, 10000);
}
