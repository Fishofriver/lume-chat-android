import { modelSupportsReasoningEffort } from "@/lib/reasoning";
import type {
  CapabilitySetting,
  ModelCapabilities,
} from "@/lib/types";

export interface ResolvedModelCapabilities {
  vision: boolean;
  tools: boolean;
  reasoning: boolean;
  overrides: {
    vision: boolean;
    tools: boolean;
    reasoning: boolean;
  };
}

const SETTINGS: readonly CapabilitySetting[] = ["auto", "on", "off"];

function normalizeSetting(value: unknown): CapabilitySetting | undefined {
  return typeof value === "string" && SETTINGS.includes(value as CapabilitySetting)
    ? (value as CapabilitySetting)
    : undefined;
}

export function sanitizeModelCapabilities(value: unknown): ModelCapabilities | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  const out: ModelCapabilities = {};
  const vision = normalizeSetting(raw.vision);
  const tools = normalizeSetting(raw.tools);
  const reasoning = normalizeSetting(raw.reasoning);
  if (vision && vision !== "auto") out.vision = vision;
  if (tools && tools !== "auto") out.tools = tools;
  if (reasoning && reasoning !== "auto") out.reasoning = reasoning;
  return Object.keys(out).length > 0 ? out : undefined;
}

function autoVision(modelId: string, label?: string): boolean {
  const id = modelId.trim().toLowerCase();
  const full = `${id} ${(label ?? "").trim().toLowerCase()}`;
  if (!full.trim()) return false;
  // DeepSeek V4 / V4.1 Flash and the VL / vision model family are multimodal.
  // Older deepseek-chat / v3 / reasoner models stay text-only by default.
  if (/deepseek/.test(full)) {
    if (
      /(^|[-_.\s])(?:v4(?:[.\-]?\d+)?|vl|vision|omni)(?:[-_.\s]|$)/.test(id) ||
      /(^|[-_.\s])flash(?:[-_.\s]|$)/.test(id) ||
      (/v4/.test(full) && /flash/.test(full))
    ) {
      return true;
    }
  }
  // MiniMax M4 / M4-Highspeed and the VL / vision variants accept images.
  // Older MiniMax text-only models stay text-only by default.
  if (/minimax/.test(full)) {
    if (
      /(^|[-_.\s])m4(?:[-_.\s]|$)/.test(full) ||
      /(^|[-_.\s])(?:vl|vision|omni)(?:[-_.\s]|$)/.test(full)
    ) {
      return true;
    }
  }
  return /(^|[-_./\s])(?:gpt-4o|gpt-4\.1|gpt-4\.5|gpt-5|gpt-6|gpt-7|o[134](?:-pro)?|claude-(?:3|4)|gemini-(?:1\.5|2|3)|grok-(?:2|3|4|vision)|qwen[^/\s]*(?:vl|omni)|qvq|glm-4(?:\.\d+)?v|internvl|llava|pixtral|kimi[^/\s]*(?:vl|vision)|minicpm-v|molmo|idefics|cogvlm)/i.test(
    full,
  );
}

function autoTools(modelId: string, label?: string): boolean {
  const full = `${modelId} ${label ?? ""}`.trim().toLowerCase();
  if (!full) return false;
  return !/(^|[-_./\s])(?:o1-mini|o1-preview|whisper|tts|embedding|moderation|rerank)(?:$|[-_./\s])/.test(
    full,
  );
}

function resolve(
  setting: CapabilitySetting | undefined,
  fallback: () => boolean,
): { value: boolean; overridden: boolean } {
  if (setting === "on") return { value: true, overridden: true };
  if (setting === "off") return { value: false, overridden: true };
  return { value: fallback(), overridden: false };
}

export function resolveModelCapabilities(
  modelId: string,
  label?: string,
  capabilities?: ModelCapabilities,
): ResolvedModelCapabilities {
  const vision = resolve(normalizeSetting(capabilities?.vision), () => autoVision(modelId, label));
  const tools = resolve(normalizeSetting(capabilities?.tools), () => autoTools(modelId, label));
  const reasoning = resolve(normalizeSetting(capabilities?.reasoning), () =>
    modelSupportsReasoningEffort(modelId, label),
  );
  return {
    vision: vision.value,
    tools: tools.value,
    reasoning: reasoning.value,
    overrides: {
      vision: vision.overridden,
      tools: tools.overridden,
      reasoning: reasoning.overridden,
    },
  };
}

export function modelSupportsVision(
  modelId: string,
  label?: string,
  capabilities?: ModelCapabilities,
): boolean {
  return resolveModelCapabilities(modelId, label, capabilities).vision;
}

export function modelSupportsTools(
  modelId: string,
  label?: string,
  capabilities?: ModelCapabilities,
): boolean {
  return resolveModelCapabilities(modelId, label, capabilities).tools;
}

export function modelSupportsReasoning(
  modelId: string,
  label?: string,
  capabilities?: ModelCapabilities,
): boolean {
  return resolveModelCapabilities(modelId, label, capabilities).reasoning;
}

export const CAPABILITY_SETTING_OPTIONS: Array<{
  value: CapabilitySetting;
  label: string;
}> = [
  { value: "auto", label: "自动" },
  { value: "on", label: "支持" },
  { value: "off", label: "不支持" },
];
