import { BookOpen, Code2, ListTodo, Sparkles } from "lucide-react";

import { LogoMark } from "@/components/Logo";

const SUGGESTIONS = [
  {
    icon: Sparkles,
    title: "帮我理清一个想法",
    summary: "拆解目标、风险与行动",
    prompt: "我有一个还不成熟的想法，请帮我把它拆成清晰的目标、风险和下一步行动。",
  },
  {
    icon: Code2,
    title: "解释一段代码",
    summary: "解释流程与边界问题",
    prompt: "请用通俗的语言解释一段代码的执行流程，并指出可能的边界问题。",
  },
  {
    icon: BookOpen,
    title: "总结并提炼重点",
    summary: "提炼三条重点与追问",
    prompt: "帮我把一段长内容压缩成三条重点，并给出需要继续追问的问题。",
  },
  {
    icon: ListTodo,
    title: "制定一个计划",
    summary: "拆解步骤与检查进度",
    prompt: "请为一个持续两周的学习计划列出可执行的安排，并给出检查进度的方式。",
  },
];

export function EmptyState({
  onPick,
}: {
  onPick: (prompt: string) => void;
}) {
  return (
    <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col items-center justify-center px-4 py-4 sm:px-6 sm:py-8">
      <div className="flex flex-col items-center text-center">
        <LogoMark size="md" className="mb-3 shadow-md" />
        <h1 className="text-balance text-xl font-semibold tracking-[-0.03em] text-ink sm:text-2xl">
          今天想聊点什么？
        </h1>
        <p className="mt-1.5 max-w-lg text-balance text-xs leading-5 text-muted sm:text-sm">
          问问题、写东西、读代码，或者只是把脑子里一开始很乱的想法放在这里。
        </p>
      </div>

      <div className="mt-5 grid w-full max-w-[22rem] grid-cols-2 gap-2.5 sm:mt-7 sm:max-w-2xl sm:grid-cols-4">
        {SUGGESTIONS.map(({ icon: Icon, title, summary, prompt }) => (
          <button
            key={title}
            type="button"
            onClick={() => onPick(prompt)}
            className="flex min-h-[4.5rem] items-center gap-2.5 rounded-2xl border border-line bg-surface/70 p-2.5 text-left transition hover:border-accent/40 hover:bg-surface hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:p-3"
          >
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent">
              <Icon className="h-4 w-4" aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-xs font-medium leading-4 text-ink">{title}</span>
              <span className="mt-0.5 block text-[10px] leading-3 text-muted">
                {summary}
              </span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
