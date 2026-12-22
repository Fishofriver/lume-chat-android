import { describe, expect, it, vi } from "vitest";
import { createPlanControl, executeTaskPlan, isPlanRecord, parseTaskPlan, planToolAllowed } from "@/lib/client/task-plan";

const text = { title: "Summarize", description: "Summarize three source paragraphs", tools: [] };
const make = (steps: unknown[]) => JSON.stringify({ steps });
const ready = () => Promise.resolve(true);

describe("plan validation", () => {
  it("accepts only a bounded structured plan and removes duplicate tool names", () => {
    const source = make([text, { title: "Create", description: "Generate a report in the app", tools: ["create_document", "create_document"] }]);
    const plan = parseTaskPlan(source)!;
    expect(plan.steps).toHaveLength(2);
    expect(plan.steps[1].tools).toEqual(["create_document"]);
    expect(planToolAllowed(plan.steps[0], "create_document")).toBe(false);
    expect(planToolAllowed(plan.steps[1], "create_document")).toBe(true);
    expect(planToolAllowed(plan.steps[1], "delete_path")).toBe(false);
    expect(parseTaskPlan(String.fromCharCode(96).repeat(3) + "json\n" + source + "\n" + String.fromCharCode(96).repeat(3))).toEqual(plan);
  });

  it.each([
    "<lume-tool>{}</lume-tool>", make([]), make(Array(9).fill(text)),
    make([{ ...text, description: "x".repeat(361) }]), make([{ ...text, title: " " }]),
    make([{ ...text, tools: ["delete_path"] }]), make([{ ...text, tools: ["constructor"] }]),
    make([{ ...text, tools: [null] }]), make([{ ...text, tools: "read_text_file" }]),
    "x".repeat(12001),
  ])("rejects malformed or unsupported proposals", source => {
    expect(parseTaskPlan(source)).toBeUndefined();
  });
});

describe("confirmed plan execution", () => {
  const plan = parseTaskPlan(make([text, { ...text, title: "Save" }]))!;

  it("starts each confirmed step once and in order", async () => {
    const work = vi.fn(async () => true);
    await expect(executeTaskPlan(plan, ready, work)).resolves.toBe("done");
    expect(work.mock.calls).toEqual([[plan.steps[0], 0], [plan.steps[1], 1]]);
  });

  it("stops at a failed step without running dependent steps", async () => {
    const work = vi.fn(async () => false);
    await expect(executeTaskPlan(plan, ready, work)).resolves.toBe("failed");
    expect(work).toHaveBeenCalledTimes(1);
  });

  it("waits at a safe point while the current operation finishes, then resumes once", async () => {
    const control = createPlanControl();
    const paused = vi.fn();
    let finish!: () => void;
    const inFlight = new Promise<void>(resolve => { finish = resolve; });
    const work = vi.fn(async (_step, index) => {
      if (index === 0) await inFlight;
      return true;
    });
    const task = executeTaskPlan(plan, () => control.checkpoint(paused), work);
    await Promise.resolve();
    control.pause();
    expect(work).toHaveBeenCalledTimes(1);
    expect(paused).not.toHaveBeenCalled();
    finish();
    await Promise.resolve();
    await Promise.resolve();
    expect(paused).toHaveBeenCalledOnce();
    expect(work).toHaveBeenCalledTimes(1);
    control.resume();
    await expect(task).resolves.toBe("done");
    expect(work).toHaveBeenCalledTimes(2);
  });

  it("cancels a paused task without dispatching its next step", async () => {
    const control = createPlanControl();
    control.pause();
    const work = vi.fn(async () => true);
    const task = executeTaskPlan(plan, () => control.checkpoint(() => {}), work);
    control.controller.abort();
    control.resume();
    await expect(task).resolves.toBe("cancelled");
    expect(work).not.toHaveBeenCalled();
  });
});

describe("plan records", () => {
  it("recognizes persisted markers and Stage8 results without requiring another task run", () => {
    expect(isPlanRecord({ role: "assistant", content: "Result", planRecord: true })).toBe(true);
    expect(isPlanRecord({ role: "assistant", content: "**步骤 1 · 写报告**\n\n结果" })).toBe(true);
    expect(isPlanRecord({ role: "assistant", content: "**已确认的任务计划**\n\n1. 操作" })).toBe(true);
    expect(isPlanRecord({ role: "assistant", content: "这里是普通回复" })).toBe(false);
    expect(isPlanRecord({ role: "user", content: "**步骤 1 · 写报告**\n\n结果" })).toBe(false);
  });
});
