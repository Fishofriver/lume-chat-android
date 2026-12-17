import { BookOpen, Code2, ListTodo, Sparkles } from "lucide-react";

import { LogoMark } from "@/components/Logo";

const SUGGESTIONS = [
  {
    icon: Sparkles,
    title: "帮我理清一个想法",
    prompt: "我有一个还不成熟的想法，请帮我把它拆成清晰的目标、风险和下一步行动。",
  },
  {
    icon: Code2,
    title: "解释一段代码",
    prompt: "请用通俗的语言解释一段代码的执行流程，并指出可能的边界问题。",
  },
  {
    icon: BookOpen,
    title: "总结并提炼重点",
    prompt: "帮我把一段长内容压缩成三条重点，并给出需要继续追问的问题。",
  },
  {
    icon: ListTodo,
    title: "制定一个计划",
    prompt: "请为一个持续两周的学习计划列出可执行的安排，并给出检查进度的方式。",
  },
];

export function EmptyState({
  onPick,
}: {
  onPick: (prompt: string) => void;
}) {
  return (
    <div className="mx-auto flex h-full w-full max-w-3xl flex-col items-center justify-center px-4 py-10 sm:px-6">
      <div className="flex flex-col items-center text-center">
        <LogoMark size="lg" className="mb-5 shadow-lg" />
        <h1 className="text-balance text-2xl font-semibold tracking-[-0.03em] text-ink sm:text-3xl">
          今天想聊点什么？
        </h1>
        <p className="mt-2 max-w-lg text-balance text-sm leading-6 text-muted">
          问问题、写东西、读代码，或者只是把脑子里一开始很乱的想法放在这里。
        </p>
      </div>

      <div className="mt-8 grid w-full grid-cols-1 gap-2.5 sm:grid-cols-2">
        {SUGGESTIONS.map(({ icon: Icon, title, prompt }) => (
          <button
            key={title}
            type="button"
            onClick={() => onPick(prompt)}
            className="flex items-start gap-3 rounded-2xl border border-line bg-surface/70 p-3.5 text-left transition hover:border-accent/40 hover:bg-surface hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
              <Icon className="h-4 w-4" aria-hidden="true" />
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-medium text-ink">{title}</span>
              <span className="mt-1 block text-xs leading-5 text-muted line-clamp-2">
                {prompt}
              </span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
