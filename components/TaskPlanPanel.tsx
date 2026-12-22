"use client";

import { Modal } from "@/components/Modal";
import { PLAN_TOOLS, type TaskPlan } from "@/lib/client/task-plan";

export type PlanPhase = "drafting" | "review" | "running" | "pausing" | "paused" | "cancelling";
export interface PlanView { phase: PlanPhase; step: number; plan?: TaskPlan; model: string }

const button = "rounded-lg border border-line px-2.5 py-1.5 text-xs font-medium hover:bg-accent-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

export function TaskPlanPanel({ view, onApprove, onRevise, onPause, onResume, onCancel }: {
  view: PlanView;
  onApprove: () => void;
  onRevise: () => void;
  onPause: () => void;
  onResume: () => void;
  onCancel: () => void;
}) {
  const { phase, plan, step } = view;
  if (phase === "review" && plan) {
    return <Modal open title="确认本次任务计划" onClose={onCancel}>
      <div className="space-y-3 p-4">
        <p className="text-xs leading-5 text-muted">确认后按顺序执行全部步骤，仍会沿用原有的工具权限审批。可以暂停或取消。</p>
        <p className="text-xs text-muted">执行模型 · {view.model}</p>
        <ol className="space-y-2">
          {plan.steps.map((item, index) => (
            <li key={index} className="break-words rounded-xl border border-line bg-canvas p-3 text-sm">
              <p className="font-medium">{index + 1}. {item.title}</p>
              <p className="mt-1 whitespace-pre-wrap text-xs leading-5 text-muted">{item.description}</p>
              <p className="mt-1 text-xs text-muted">{item.tools.length ? "可用工具 · " + item.tools.map(name => PLAN_TOOLS[name]).join("、") : "纯文本步骤"}</p>
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className={button} onClick={onCancel}>取消计划</button>
          <button type="button" className={button} onClick={onRevise}>返回修改</button>
          <button type="button" className={button + " bg-accent text-white hover:bg-accent/90"} onClick={onApprove}>确认并执行</button>
        </div>
      </div>
    </Modal>;
  }
  const label = phase === "drafting" ? "正在拟定计划"
    : phase === "pausing" ? "将在当前操作结束后暂停"
    : phase === "paused" ? "计划已暂停"
    : phase === "cancelling" ? "正在取消计划" : "正在执行计划";
  return <section aria-label="计划模式进度" className="mx-auto flex w-full max-w-3xl flex-wrap items-center gap-2 border-t border-line px-4 py-2 text-xs">
    <div className="min-w-0 flex-1" role="status">
      <p className="font-medium text-ink">{label}</p>
      {plan && step >= 0 && <p className="truncate text-muted">步骤 {step + 1}/{plan.steps.length} · {plan.steps[step]?.title}</p>}
    </div>
    {phase === "running" && <button type="button" className={button} onClick={onPause}>暂停</button>}
    {(phase === "pausing" || phase === "paused") && <button type="button" className={button} onClick={onResume}>继续执行</button>}
    {phase !== "cancelling" && <button type="button" className={button} onClick={onCancel}>取消计划</button>}
  </section>;
}
