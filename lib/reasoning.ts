import type { ModelCapabilities, ProviderApiStyle, ReasoningEffort } from "@/lib/types";

type ExplicitEffort = Exclude<ReasoningEffort, "auto">;
type OpenAIEffort = "none" | "low" | "high" | "max" | "xhigh";

export const REASONING_EFFORT_OPTIONS = [
  { value: "none", label: "不思考", color: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200" },
  { value: "low", label: "低", color: "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200" },
  { value: "high", label: "高", color: "bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-200" },
  { value: "max", label: "最大", color: "bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-200" },
] as const satisfies ReadonlyArray<{ value: ExplicitEffort; label: string; color: string }>;

export const LEGACY_REASONING_NOTICE = "旧版推理档位「中」已迁移为「低」。";

export function normalizeReasoningEffort(value: unknown): ReasoningEffort {
  if (value === "medium") return "low";
  return REASONING_EFFORT_OPTIONS.find((option) => option.value === value)?.value ?? "auto";
}

type ReasoningControl =
  | { type: "openai"; effort: OpenAIEffort }
  | { type: "disabled" }
  | { type: "deepseek"; effort: ExplicitEffort }
  | { type: "budget"; tokens: number }
  | { type: "adaptive"; effort: "low" | "high" | "max" };

export interface ReasoningProfile {
  controls: Partial<Record<ExplicitEffort, ReasoningControl>>;
  /** Some models reject sampling parameters even with provider-default effort. */
  omitTemperature?: boolean;
  deepseek?: boolean;
  reason?: string;
}

const OA_LOW_HIGH = {
  low: { type: "openai", effort: "low" },
  high: { type: "openai", effort: "high" },
} satisfies ReasoningProfile["controls"];
const DEFAULT_ONLY = { controls: {}, reason: "这个模型与接口组合的推理档位尚未确认。请求沿用服务商默认。" };

function knownModelId(modelId: string): string {
  return modelId.trim().toLowerCase().replace(/-\d{8}$/, "").replace(/-\d{4}-\d{2}-\d{2}$/, "");
}

export function isDeepSeekReasoningModel(modelId: string): boolean {
  return /^deepseek-(?:flash|v4-(?:flash(?:-vision-exp)?|pro)|v4\.1-flash(?:-1214)?)$/.test(knownModelId(modelId));
}

/** Resolve explicit controls using the actual model ID and request protocol.
 * A generic reasoning capability only describes whether the model can think.
 */
export function resolveReasoningProfile(
  style: ProviderApiStyle | undefined,
  modelId: string,
  capabilities?: ModelCapabilities,
): ReasoningProfile {
  const id = knownModelId(modelId);
  let profile: ReasoningProfile = DEFAULT_ONLY;
  if (style && isDeepSeekReasoningModel(id)) {
    profile = {
      deepseek: true,
      controls: Object.fromEntries(REASONING_EFFORT_OPTIONS.map(({ value }) => [
        value,
        style === "responses" ? { type: "openai", effort: value } : { type: "deepseek", effort: value },
      ])),
    };
  } else if (style === "messages") {
    if (/^claude-(opus|sonnet)-4-6$/.test(id)) {
      profile = { controls: {
        none: { type: "disabled" },
        low: { type: "adaptive", effort: "low" },
        high: { type: "adaptive", effort: "high" },
        max: { type: "adaptive", effort: "max" },
      } };
    } else if (/^claude-(?:3-7-sonnet(?:-latest)?|(?:sonnet|opus)-4(?:-[15])?|haiku-4-5)$/.test(id)) {
      profile = { controls: {
        none: { type: "disabled" },
        low: { type: "budget", tokens: 1024 },
        high: { type: "budget", tokens: 8192 },
      } };
    }
  } else if (style === "chat" || style === "responses") {
    if (/^gpt-5\.[124]$/.test(id)) {
      profile = { controls: {
        ...OA_LOW_HIGH,
        none: { type: "openai", effort: "none" },
        ...(id === "gpt-5.1" ? {} : { max: { type: "openai" as const, effort: "xhigh" as const } }),
      }, omitTemperature: true };
    } else if (/^(?:gpt-5(?:-mini|-nano)?|o1|o3(?:-mini)?|o4-mini)$/.test(id)) {
      profile = { controls: OA_LOW_HIGH, omitTemperature: true };
    } else if (/^(?:o1-pro|o3-pro|gpt-5(?:\.\d)?-pro|deepseek-r1|deepseek-reasoner)$/.test(id)) {
      profile = { controls: {}, reason: "此型号没有在当前接口中启用可调档位，请使用服务商默认。" };
    }
  }
  if (capabilities?.reasoning === "off") {
    return { ...profile, controls: {}, reason: "当前渠道的模型配置已关闭推理档位控制。" };
  }
  if (profile === DEFAULT_ONLY && modelId && !modelSupportsReasoningEffort(modelId)) {
    return { controls: {}, reason: "这个模型没有可用的推理档位。" };
  }
  return profile;
}

export function effectiveReasoningEffort(
  profile: ReasoningProfile,
  value: ReasoningEffort | undefined,
): ReasoningEffort {
  return value && value !== "auto" && profile.controls[value] ? value : "auto";
}

/** Broad recognition used by the capability editor, independently of wire controls. */
export function modelSupportsReasoningEffort(modelId: string, label?: string): boolean {
  const id = modelId.trim().toLowerCase();
  const name = `${id} ${(label ?? "").trim().toLowerCase()}`.trim();
  if (!name) return false;
  return !/^gpt-(?:3|4)(?:o|\.\d)?(?:$|[-_.])|^claude-3-(?:5|haiku|opus|sonnet)|^deepseek-(?:chat|v3|v2|distill)/.test(id);
}
