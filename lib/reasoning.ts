import type { ReasoningEffort } from "@/lib/types";

export const REASONING_EFFORT_OPTIONS: Array<{
  value: ReasoningEffort;
  label: string;
  description: string;
}> = [
  { value: "auto", label: "自动", description: "使用模型默认的推理行为" },
  { value: "low", label: "低", description: "更快响应，适合简单任务" },
  { value: "medium", label: "中", description: "在速度与深入程度之间平衡" },
  { value: "high", label: "高", description: "更深入地思考，耗时可能更长" },
];

export function isReasoningEffort(value: unknown): value is ReasoningEffort {
  return value === "auto" || value === "low" || value === "medium" || value === "high";
}

export function reasoningEffortLabel(effort: ReasoningEffort | undefined): string {
  return (
    REASONING_EFFORT_OPTIONS.find((option) => option.value === (effort ?? "auto"))?.label ??
    "自动"
  );
}

/** Anthropic extended-thinking token budget for an explicit effort level. */
export function reasoningBudgetTokens(effort: Exclude<ReasoningEffort, "auto">): number {
  if (effort === "low") return 1024;
  if (effort === "high") return 8192;
  return 4096;
}

/**
 * Heuristic capability check used until model metadata can be edited by the user.
 * Unknown/custom models are optimistically allowed so OpenAI-compatible gateways
 * can still use the effort parameter.
 */
export function modelSupportsReasoningEffort(modelId: string, label?: string): boolean {
  const id = modelId.trim().toLowerCase();
  const name = `${id} ${(label ?? "").trim().toLowerCase()}`.trim();
  if (!name) return false;
  if (
    /(^|[-_./\s])(o[134]|r1)([-_./\s]|$)|reasoner|thinking|reasoning|deepseek-(?:r1|v4|reasoner)|gpt-(?:5|6|7)|claude-(?:3[-.]7|4)|gemini-(?:2\.5|3)|qwq/.test(
      name,
    )
  ) {
    return true;
  }
  if (
    /^gpt-4(?:o|\.1|\.5)?(?:$|[-_.])/.test(id) ||
    /^gpt-3/.test(id) ||
    /^claude-3-(?:5|haiku|opus|sonnet)/.test(id) ||
    /^deepseek-(?:chat|v3|v2|distill)/.test(id)
  ) {
    return false;
  }
  return true;
}
