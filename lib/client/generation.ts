import { streamChat, type ChatRequest, type ChatStreamOptions } from "@/lib/client/chat";
import { sleep } from "@/lib/client/sleep";

export function createDeltaBuffer(emit: (content: string, reasoning: string) => void) {
  let content = "";
  let reasoning = "";
  let timer: number | undefined;
  function flush() {
    window.clearTimeout(timer);
    timer = undefined;
    if (!content && !reasoning) return;
    const text = content;
    const thought = reasoning;
    content = reasoning = "";
    emit(text, thought);
  }
  function append(text: string, thought: string) {
    content += text;
    reasoning += thought;
    timer ??= window.setTimeout(flush, 60);
  }
  return { append, flush };
}

// Every attempt, including the fallback model, owns and drains its buffer.
export async function streamGeneration(
  request: ChatRequest,
  options: Pick<ChatStreamOptions, "idleTimeoutMs"> & {
    signal: AbortSignal;
    retries: number;
    onRetry: (attempt: number) => void;
    onBatch: (content: string, reasoning: string) => void;
    useToolFallback: (error: string, status?: number) => boolean;
  },
) {
  const { signal, idleTimeoutMs, retries } = options;
  for (let attempt = 0; ; attempt++) {
    let started = false;
    const buffer = createDeltaBuffer((content, reasoning) => {
      started = true;
      options.onBatch(content, reasoning);
    });
    signal.addEventListener("abort", buffer.flush, { once: true });
    let result;
    try {
      result = await streamChat(request, {
        signal, idleTimeoutMs,
        onDelta: text => buffer.append(text, ""),
        onReasoning: text => buffer.append("", text),
      });
    } finally {
      signal.removeEventListener("abort", buffer.flush);
      buffer.flush();
    }
    if (result.ok || result.cancelled || started || signal.aborted || attempt >= retries ||
        options.useToolFallback(result.error, result.status)) return result;
    options.onRetry(attempt + 1);
    await sleep(400 * (attempt + 1), signal);
  }
}
