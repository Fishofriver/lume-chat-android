import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockHttp = vi.hoisted(() => ({
  addListener: vi.fn(),
  postStream: vi.fn(),
  cancel: vi.fn(),
  getJson: vi.fn(),
}));

vi.mock("@/lib/client/http", () => ({
  LumeHttp: mockHttp,
  newRequestId: (prefix: string) => `${prefix}-test`,
}));

vi.mock("@/lib/client/attachments", () => ({
  enrichChatMessages: vi.fn(async (messages: unknown) => messages),
}));

vi.mock("@/lib/client/providers", () => ({
  recordSuccess: vi.fn(),
  resolveChatProvider: vi.fn(async () => ({
    provider: {
      id: "mock",
      name: "Mock",
      baseUrl: "http://127.0.0.1:8765/v1",
      apiStyle: "chat" as const,
      apiKey: "test-key",
      models: [],
      createdAt: 1,
      updatedAt: 1,
    },
  })),
}));

import { streamGeneration } from "@/lib/client/generation";
import { enrichChatMessages } from "@/lib/client/attachments";
import { streamChat, type ChatRequest } from "@/lib/client/chat";
import { resolveChatProvider } from "@/lib/client/providers";

let emit: ((event: { requestId: string; text: string }) => void) | undefined;
let removeListener: ReturnType<typeof vi.fn>;

function request(patch: Partial<ChatRequest> = {}): ChatRequest {
  return {
    model: "mock-chat",
    messages: [{ role: "user", content: "hello" }],
    systemPrompt: "system prompt",
    ...patch,
  };
}

beforeEach(() => {
  emit = undefined;
  removeListener = vi.fn(async () => {});
  mockHttp.addListener.mockImplementation(
    async (_event: string, callback: (event: { requestId: string; text: string }) => void) => {
      emit = callback;
      return { remove: removeListener };
    },
  );
  mockHttp.postStream.mockResolvedValue({ ok: true });
  mockHttp.cancel.mockResolvedValue({});
  vi.mocked(enrichChatMessages).mockImplementation(async (messages) => messages);
  vi.mocked(resolveChatProvider).mockResolvedValue({
    provider: {
      id: "mock",
      name: "Mock",
      baseUrl: "http://127.0.0.1:8765/v1",
      apiStyle: "chat",
      apiKey: "test-key",
      models: [],
      createdAt: 1,
      updatedAt: 1,
    },
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("streamChat validation", () => {
  it("rejects missing model, empty messages and invalid roles", async () => {
    await expect(streamChat(request({ model: " " }), { onDelta: vi.fn() })).resolves.toMatchObject({
      ok: false,
      error: "请选择模型",
    });
    await expect(streamChat(request({ messages: [] }), { onDelta: vi.fn() })).resolves.toMatchObject({
      ok: false,
      error: "至少需要一条消息",
    });
    const tooMany = Array.from({ length: 301 }, () => ({
      role: "user" as const,
      content: "x",
    }));
    await expect(
      streamChat(request({ messages: tooMany }), { onDelta: vi.fn() }),
    ).resolves.toMatchObject({ ok: false, error: "消息数量超过限制（最多 300 条）" });
    const badRole = [{ role: "system", content: "x" }] as unknown as ChatRequest["messages"];
    await expect(streamChat(request({ messages: badRole }), { onDelta: vi.fn() })).resolves.toMatchObject({
      ok: false,
      error: "请求参数不正确",
    });
  });

  it("rejects empty content, oversized content and a non-user last message", async () => {
    await expect(
      streamChat(
        request({ messages: [{ role: "user", content: "   " }] }),
        { onDelta: vi.fn() },
      ),
    ).resolves.toMatchObject({ ok: false, error: "消息不能为空" });
    await expect(
      streamChat(
        request({ messages: [{ role: "user", content: "x".repeat(12001) }] }),
        { onDelta: vi.fn() },
      ),
    ).resolves.toMatchObject({ ok: false, error: "单条消息不能超过 12000 个字符" });
    await expect(
      streamChat(
        request({
          messages: [
            { role: "user", content: "hi" },
            { role: "assistant", content: "hello" },
          ],
        }),
        { onDelta: vi.fn() },
      ),
    ).resolves.toMatchObject({ ok: false, error: "最后一条消息必须来自用户" });
  });

  it("supports assistant tool-call and tool-result messages", async () => {
    const bodies: string[] = [];
    mockHttp.postStream.mockImplementation(async (options: { body: string }) => {
      bodies.push(options.body);
      return { ok: true };
    });
    const result = await streamChat(
      request({
        messages: [
          { role: "user", content: "list files" },
          {
            role: "assistant",
            content: "",
            toolCalls: [{ id: "c1", name: "list_directory", arguments: '{"directory":"D"}' }],
          },
          { role: "tool", content: "a.txt", toolCallId: "c1", name: "list_directory" },
        ],
      }),
      { onDelta: vi.fn() },
    );
    expect(result.ok).toBe(true);
    const body = JSON.parse(bodies[0]);
    expect(body.messages).toHaveLength(4);
    expect(body.messages[2].tool_calls[0].id).toBe("c1");
    expect(body.messages[3]).toEqual({ role: "tool", tool_call_id: "c1", content: "a.txt" });
  });
});

describe("streamChat streaming", () => {
  it("parses SSE deltas, reasoning and tool calls from native chunks", async () => {
    const onDelta = vi.fn();
    const onReasoning = vi.fn();
    const chunks = [
      'data: {"choices":[{"delta":{"reasoning_content":"plan"}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"Hel"}}]}\r\n\r\n',
      'data: {"choices":[{"delta":{"content":"lo"}}]}\n\n',
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"list_directory","arguments":"{\\"di"}}]}}]}\n\n',
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"rectory\\":\\"D\\"}"}}]}}]}\n\n',
      "data: [DONE]\n\n",
    ];
    mockHttp.postStream.mockImplementation(async () => {
      for (const text of chunks) emit?.({ requestId: "chat-test", text });
      return { ok: true };
    });

    const result = await streamChat(request({ tools: [] }), { onDelta, onReasoning });
    expect(result).toMatchObject({
      ok: true,
      toolCalls: [
        {
          id: "c1",
          name: "list_directory",
          arguments: '{"directory":"D"}',
        },
      ],
    });
    expect(onDelta.mock.calls.map((call) => call[0])).toEqual(["Hel", "lo"]);
    expect(onReasoning).toHaveBeenCalledWith("plan");
    expect(removeListener).toHaveBeenCalled();
    expect(mockHttp.cancel).not.toHaveBeenCalled();
  });

  it("sends endpoint, auth headers and body through the native bridge", async () => {
    let sent: { url: string; headers: Record<string, string>; body: string; requestId: string } | undefined;
    mockHttp.postStream.mockImplementation(async (options: typeof sent) => {
      sent = options;
      return { ok: true };
    });
    const result = await streamChat(request(), { onDelta: vi.fn() });
    expect(result.ok).toBe(true);
    expect(sent?.url).toBe("http://127.0.0.1:8765/v1/chat/completions");
    expect(sent?.headers.Authorization).toBe("Bearer test-key");
    expect(sent?.requestId).toBe("chat-test");
    const body = JSON.parse(sent?.body ?? "{}");
    expect(body.messages[0]).toEqual({ role: "system", content: "system prompt" });
    expect(body.messages[1]).toEqual({ role: "user", content: "hello" });
    expect(body.stream).toBe(true);
  });

  it("revalidates the preference against the actual fallback model and configured override", async () => {
    const original = await vi.mocked(resolveChatProvider)("mock", "mock-chat");
    if (!original.provider) throw new Error("Missing fixture provider");
    const provider = original.provider;
    vi.mocked(resolveChatProvider).mockImplementation(async (id) => ({
      provider: {
        ...provider,
        apiStyle: id === "backup" ? "responses" : "chat",
        models: id === "off" ? [{ id: "gpt-5.2", label: "Same ID", capabilities: { reasoning: "off" } }] : [],
      },
    }));
    const readBody = () => JSON.parse(mockHttp.postStream.mock.lastCall?.[0].body ?? "{}");
    await streamChat(request({ providerId: "main", model: "gpt-5.2", reasoningEffort: "max" }), { onDelta: vi.fn() });
    expect(readBody().reasoning_effort).toBe("xhigh");
    await streamChat(request({ providerId: "backup", model: "gpt-5.1", reasoningEffort: "max" }), { onDelta: vi.fn() });
    expect(readBody().reasoning).toBeUndefined();
    await streamChat(request({ providerId: "off", model: "gpt-5.2", reasoningEffort: "max" }), { onDelta: vi.fn() });
    expect(readBody().reasoning_effort).toBeUndefined();
  });

  it("keeps signed Anthropic thinking blocks for the current tool continuation", async () => {
    const original = await vi.mocked(resolveChatProvider)("mock", "mock-chat");
    if (!original.provider) throw new Error("Missing fixture provider");
    vi.mocked(resolveChatProvider).mockResolvedValue({ provider: { ...original.provider, apiStyle: "messages" } });
    const events = [
      { type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "", signature: "" } },
      { type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: "check" } },
      { type: "content_block_delta", index: 0, delta: { type: "signature_delta", signature: "fixture" } },
      { type: "content_block_start", index: 1, content_block: { type: "tool_use", id: "call_1", name: "test", input: {} } },
      { type: "message_stop" },
    ];
    mockHttp.postStream.mockImplementationOnce(async () => {
      emit?.({ requestId: "chat-test", text: events.map(event => `data: ${JSON.stringify(event)}\n\n`).join("") });
      return { ok: true };
    });
    const next = request({ model: "claude-sonnet-4-6", reasoningEffort: "high" });
    const result = await streamChat(next, { onDelta: vi.fn() });
    if (!result.ok || !result.toolCalls) throw new Error("Missing fixture tool call");
    expect(result.anthropicThinking).toEqual([{ type: "thinking", thinking: "check", signature: "fixture" }]);
    await streamChat({
      ...next,
      messages: [
        ...next.messages,
        { role: "assistant", content: "", toolCalls: result.toolCalls, anthropicThinking: result.anthropicThinking },
        { role: "tool", content: "done", toolCallId: "call_1" },
      ],
    }, { onDelta: vi.fn() });
    const body = JSON.parse(mockHttp.postStream.mock.lastCall?.[0].body ?? "{}");
    expect(body.messages[1].content[0]).toEqual({ type: "thinking", thinking: "check", signature: "fixture" });
  });

  it("parses a non-streamed JSON response when the relay ignores stream", async () => {
    const onDelta = vi.fn();
    mockHttp.postStream.mockImplementation(async () => {
      emit?.({
        requestId: "chat-test",
        text: JSON.stringify({
          choices: [{ message: { content: "full answer", reasoning_content: "why" } }],
        }),
      });
      return { ok: true };
    });
    const onReasoning = vi.fn();
    const result = await streamChat(request(), { onDelta, onReasoning });
    expect(result.ok).toBe(true);
    expect(onDelta).toHaveBeenCalledWith("full answer");
    expect(onReasoning).toHaveBeenCalledWith("why");
  });

  it("returns a user-safe error for HTTP failures and preserves the status", async () => {
    mockHttp.postStream.mockResolvedValue({ ok: false, status: 404 });
    const result = await streamChat(request(), { onDelta: vi.fn() });
    expect(result).toMatchObject({
      ok: false,
      status: 404,
      error: "接口地址不存在或模型不可用，请检查服务商接口地址与模型 ID。",
    });

    mockHttp.postStream.mockResolvedValue({ ok: false, status: 401 });
    const auth = await streamChat(request(), { onDelta: vi.fn() });
    expect(auth).toMatchObject({ ok: false, status: 401 });
    if (!auth.ok) expect(auth.error).toContain("鉴权失败");
  });

  it("maps network failures to friendly messages", async () => {
    mockHttp.postStream.mockRejectedValue(new Error("Unable to resolve host: api.test"));
    const dns = await streamChat(request(), { onDelta: vi.fn() });
    expect(dns).toMatchObject({ ok: false, error: "无法解析服务商地址，请检查网络连接和接口地址。" });

    mockHttp.postStream.mockRejectedValue(new Error("SSL handshake failed"));
    const tls = await streamChat(request(), { onDelta: vi.fn() });
    expect(tls).toMatchObject({ ok: false, error: "安全连接失败，请检查网络环境、系统时间或代理证书。" });
  });

  it("honours an already-aborted signal", async () => {
    const controller = new AbortController();
    controller.abort();
    const result = await streamChat(request(), {
      onDelta: vi.fn(),
      signal: controller.signal,
    });
    expect(result).toMatchObject({ ok: false, cancelled: true });
    expect(mockHttp.postStream).not.toHaveBeenCalled();
  });

  it("cancels the request when the stream idles past its deadline", async () => {
    vi.useFakeTimers();
    let resolvePost: ((value: unknown) => void) | undefined;
    let cancelled = false;
    mockHttp.postStream.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvePost = resolve;
        }),
    );
    mockHttp.cancel.mockImplementation(async () => {
      cancelled = true;
      resolvePost?.({ ok: false, cancelled: true });
    });
    const promise = streamChat(request(), { onDelta: vi.fn(), idleTimeoutMs: 1000 });
    await vi.advanceTimersByTimeAsync(0);
    await Promise.resolve();
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(1000);
    await vi.advanceTimersByTimeAsync(40);
    const result = await promise;
    expect(cancelled).toBe(true);
    expect(result).toMatchObject({ ok: false, code: "idle_timeout" });
    if (!result.ok) expect(result.error).toContain("1 秒");
  });

  it("maps stream error payloads and cleans up the listener", async () => {
    mockHttp.postStream.mockImplementation(async () => {
      emit?.({
        requestId: "chat-test",
        text: 'data: {"type":"error","error":{"message":"boom"}}\n\n',
      });
      return { ok: true };
    });
    const result = await streamChat(request(), { onDelta: vi.fn() });
    expect(result).toMatchObject({ ok: false, error: "模型服务返回错误，请稍后重试。" });
    expect(removeListener).toHaveBeenCalled();
  });

  it("retries an image message once with a text description when the vision model rejects it", async () => {
    mockHttp.postStream
      .mockResolvedValueOnce({ ok: false, status: 400 })
      .mockResolvedValueOnce({ ok: true });
    const result = await streamChat(
      request({
        model: "deepseek-v4.1-flash",
        messages: [
          {
            role: "user",
            content: "这个画面是什么",
            attachments: [{ id: "up-1.png", name: "1000l54l60.png" }],
          },
        ],
      }),
      { onDelta: vi.fn() },
    );
    expect(result).toMatchObject({ ok: true });
    expect(enrichChatMessages).toHaveBeenCalledTimes(2);
    expect(vi.mocked(enrichChatMessages).mock.calls[0]?.[1]).toMatchObject({
      model: "deepseek-v4.1-flash",
      vision: true,
    });
    expect(vi.mocked(enrichChatMessages).mock.calls[1]?.[1]).toMatchObject({
      model: "deepseek-v4.1-flash",
      vision: false,
    });
  });

  it("does not retry text-only requests when the provider returns 400", async () => {
    mockHttp.postStream.mockResolvedValueOnce({ ok: false, status: 400 });
    const result = await streamChat(
      request({ model: "deepseek-v4.1-flash" }),
      { onDelta: vi.fn() },
    );
    expect(result).toMatchObject({ ok: false, status: 400 });
    expect(enrichChatMessages).toHaveBeenCalledTimes(1);
    expect(mockHttp.postStream).toHaveBeenCalledTimes(1);
  });

  it("continues automatically when reasoning exhausts the first reply and sends no fixed max_tokens", async () => {
    const sent: Array<Record<string, unknown>> = [];
    let round = 0;
    mockHttp.postStream.mockImplementation(async (options: { body: string }) => {
      sent.push(JSON.parse(options.body));
      round += 1;
      emit?.({
        requestId: "chat-test",
        text:
          round === 1
            ? 'data: {"choices":[{"delta":{"reasoning_content":"先想一想"},"finish_reason":null}]}\n\n' +
              'data: {"choices":[{"delta":{},"finish_reason":"length"}]}\n\n' +
              "data: [DONE]\n\n"
            : 'data: {"choices":[{"delta":{"content":"最终回答"},"finish_reason":null}]}\n\n' +
              'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n' +
              "data: [DONE]\n\n",
      });
      return { ok: true };
    });
    const onDelta = vi.fn();
    const onReasoning = vi.fn();
    const result = await streamChat(
      request({ model: "deepseek-v4.1-flash" }),
      { onDelta, onReasoning },
    );
    expect(result).toMatchObject({ ok: true });
    expect(mockHttp.postStream).toHaveBeenCalledTimes(2);
    expect(sent[0].max_tokens).toBeUndefined();
    expect(JSON.stringify(sent[1].messages)).toContain("继续思考");
    expect(onDelta).toHaveBeenCalledWith("最终回答");
    expect(onReasoning).toHaveBeenCalledWith("先想一想");
  });

  it("continues from the partial answer when the answer itself hits the output limit", async () => {
    const sent: Array<Record<string, unknown>> = [];
    let round = 0;
    mockHttp.postStream.mockImplementation(async (options: { body: string }) => {
      sent.push(JSON.parse(options.body));
      round += 1;
      emit?.({
        requestId: "chat-test",
        text:
          round === 1
            ? 'data: {"choices":[{"delta":{"content":"前半段"},"finish_reason":null}]}\n\n' +
              'data: {"choices":[{"delta":{},"finish_reason":"length"}]}\n\n' +
              "data: [DONE]\n\n"
            : 'data: {"choices":[{"delta":{"content":"后半段"},"finish_reason":null}]}\n\n' +
              'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n' +
              "data: [DONE]\n\n",
      });
      return { ok: true };
    });
    const onDelta = vi.fn();
    const result = await streamChat(
      request({ model: "deepseek-v4.1-flash" }),
      { onDelta },
    );
    expect(result).toMatchObject({ ok: true });
    expect(mockHttp.postStream).toHaveBeenCalledTimes(2);
    expect(sent[0].max_tokens).toBeUndefined();
    expect(sent[1].messages).toContainEqual({
      role: "assistant",
      content: "前半段",
    });
    expect(JSON.stringify(sent[1].messages)).toContain("继续输出");
    expect(onDelta.mock.calls.map((call) => call[0])).toEqual(["前半段", "后半段"]);
  });
});

describe("native bridge lifecycle", () => {
  it("drains a delayed final chunk before removing the listener", async () => {
    vi.useFakeTimers();
    const onDelta = vi.fn();
    mockHttp.postStream.mockImplementationOnce(async () => {
      setTimeout(() => emit?.({ requestId: "chat-test", text: 'data: {"choices":[{"delta":{"content":"tail"}}]}\n' }), 120);
      return { ok: true, chunkCount: 1 };
    });
    const result = streamChat(request(), { onDelta });
    await vi.advanceTimersByTimeAsync(100);
    expect(removeListener).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(20);
    expect(await result).toMatchObject({ ok: true });
    expect(onDelta).toHaveBeenCalledWith("tail");
    expect(removeListener).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not submit a request cancelled during listener registration", async () => {
    const controller = new AbortController();
    mockHttp.addListener.mockImplementationOnce(async () => {
      controller.abort();
      return { remove: removeListener };
    });
    const result = await streamChat(request(), { signal: controller.signal, onDelta: vi.fn() });
    expect(result).toMatchObject({ cancelled: true });
    expect(mockHttp.postStream).not.toHaveBeenCalled();
    expect(removeListener).toHaveBeenCalledOnce();
  });

  it("finishes cancellation even if native completion stalls and rejects stale model events", async () => {
    const controller = new AbortController();
    const onDelta = vi.fn();
    mockHttp.postStream.mockImplementationOnce(() => {
      controller.abort();
      return new Promise(() => {});
    });
    expect(await streamChat(request(), { signal: controller.signal, onDelta })).toMatchObject({ cancelled: true });
    emit?.({ requestId: "chat-test", text: 'data: {"choices":[{"delta":{"content":"stale"}}]}\n\n' });
    expect(onDelta).not.toHaveBeenCalled();
    expect(removeListener).toHaveBeenCalledOnce();
  });

  it("retries before output and flushes both channels in one batch", async () => {
    vi.useFakeTimers();
    mockHttp.postStream.mockRejectedValueOnce(new Error("network"));
    mockHttp.postStream.mockImplementationOnce(async () => {
      emit?.({ requestId: "chat-test", text: 'data: {"choices":[{"delta":{"reasoning_content":"a"}}]}\n\n' });
      emit?.({ requestId: "chat-test", text: 'data: {"choices":[{"delta":{"content":"b"}}]}\n\n' });
      return { ok: true, chunkCount: 2 };
    });
    const onBatch = vi.fn();
    const onRetry = vi.fn();
    const result = streamGeneration(request(), {
      signal: new AbortController().signal, retries: 1, onBatch, onRetry, useToolFallback: () => false,
    });
    await vi.advanceTimersByTimeAsync(401);
    expect(await result).toMatchObject({ ok: true });
    expect(onRetry).toHaveBeenCalledOnce();
    expect(onBatch).toHaveBeenCalledExactlyOnceWith("b", "a");
    expect(vi.getTimerCount()).toBe(0);
  });
});
