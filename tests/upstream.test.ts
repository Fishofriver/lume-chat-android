import { describe, expect, it } from "vitest";

import {
  buildUpstreamBody,
  extractFullReasoning,
  extractFullText,
  extractFullToolCalls,
  extractUpstreamError,
  parseUpstreamDelta,
  providerAuthHeaders,
  publicUpstreamMessage,
  upstreamEndpoint,
  upstreamFetchHeaders,
  type UpstreamMessage,
  type UpstreamTool,
} from "@/lib/client/upstream";

const tool: UpstreamTool = {
  name: "list_directory",
  description: "list files",
  parameters: { type: "object", properties: { directory: { type: "string" } } },
};

describe("upstream endpoints and headers", () => {
  it("builds endpoints for the three API styles", () => {
    expect(upstreamEndpoint("https://api.test/v1", "chat")).toBe(
      "https://api.test/v1/chat/completions",
    );
    expect(upstreamEndpoint("https://api.test/v1", "messages")).toBe(
      "https://api.test/v1/messages",
    );
    expect(upstreamEndpoint("https://api.test/v1", "responses")).toBe(
      "https://api.test/v1/responses",
    );
  });

  it("builds auth and fetch headers per style", () => {
    expect(providerAuthHeaders("k", "chat")).toEqual({ Authorization: "Bearer k" });
    expect(providerAuthHeaders("k", "messages")).toEqual({
      "x-api-key": "k",
      "anthropic-version": "2023-06-01",
    });
    expect(providerAuthHeaders("", "responses")).toEqual({});
    expect(upstreamFetchHeaders("k", "chat")).toMatchObject({
      Authorization: "Bearer k",
      "Content-Type": "application/json",
      Accept: "text/event-stream",
    });
  });
});

describe("buildUpstreamBody", () => {
  const messages: UpstreamMessage[] = [
    { role: "user", content: "hi" },
    {
      role: "assistant",
      content: "",
      toolCalls: [{ id: "call_1", name: "list_directory", arguments: '{"directory":"Docs"}' }],
    },
    { role: "tool", content: "a.txt", toolCallId: "call_1", name: "list_directory" },
  ];

  it("builds chat/completions bodies with system, tools and tool calls", () => {
    const body = buildUpstreamBody("chat", "m", messages, "sys", 0.2, 100, [tool]);
    expect(body.model).toBe("m");
    expect(body.stream).toBe(true);
    expect(body.max_tokens).toBe(100);
    expect(body.temperature).toBe(0.2);
    expect(body.messages).toEqual([
      { role: "system", content: "sys" },
      { role: "user", content: "hi" },
      {
        role: "assistant",
        content: null,
        tool_calls: [
          {
            id: "call_1",
            type: "function",
            function: { name: "list_directory", arguments: '{"directory":"Docs"}' },
          },
        ],
      },
      { role: "tool", tool_call_id: "call_1", content: "a.txt" },
    ]);
    expect(body.tools).toEqual([
      {
        type: "function",
        function: {
          name: "list_directory",
          description: "list files",
          parameters: tool.parameters,
        },
      },
    ]);
  });

  it("builds Anthropic messages with merged same-role blocks and input_schema", () => {
    const body = buildUpstreamBody("messages", "m", messages, "sys", 0.2, 100, [tool]);
    expect(body.system).toBe("sys");
    expect(body.max_tokens).toBe(100);
    expect(body.tools).toEqual([
      {
        name: "list_directory",
        description: "list files",
        input_schema: tool.parameters,
      },
    ]);
    const out = body.messages as Array<{ role: string; content: unknown[] }>;
    expect(out.map((item) => item.role)).toEqual(["user", "assistant", "user"]);
    expect(out[0].content).toEqual([{ type: "text", text: "hi" }]);
    expect(out[1].content).toEqual([
      {
        type: "tool_use",
        id: "call_1",
        name: "list_directory",
        input: { directory: "Docs" },
      },
    ]);
    expect(out[2].content).toEqual([{ type: "tool_result", tool_use_id: "call_1", content: "a.txt" }]);
  });

  it("builds Responses input with function_call and function_call_output", () => {
    const body = buildUpstreamBody("responses", "m", messages, "sys", 0.2, 100, [tool]);
    expect(body.instructions).toBe("sys");
    expect(body.max_output_tokens).toBe(100);
    expect(body.tools).toEqual([
      { type: "function", name: "list_directory", description: "list files", parameters: tool.parameters },
    ]);
    expect(body.input).toEqual([
      { role: "user", content: "hi" },
      {
        type: "function_call",
        call_id: "call_1",
        name: "list_directory",
        arguments: '{"directory":"Docs"}',
      },
      { type: "function_call_output", call_id: "call_1", output: "a.txt" },
    ]);
  });

  it("encodes image attachments for each style", () => {
    const image = [{ mime: "image/png", base64: "QUJD" }];
    const chat = buildUpstreamBody(
      "chat",
      "m",
      [{ role: "user", content: "look", images: image }],
      "",
      0.5,
      10,
    );
    expect(chat.messages).toEqual([
      {
        role: "user",
        content: [
          { type: "text", text: "look" },
          { type: "image_url", image_url: { url: "data:image/png;base64,QUJD" } },
        ],
      },
    ]);
    const anthropic = buildUpstreamBody(
      "messages",
      "m",
      [{ role: "user", content: "look", images: image }],
      "",
      0.5,
      10,
    );
    expect((anthropic.messages as Array<{ content: unknown[] }>)[0].content).toEqual([
      { type: "text", text: "look" },
      { type: "image", source: { type: "base64", media_type: "image/png", data: "QUJD" } },
    ]);
  });

  it("maps reasoning effort per API style and omits temperature when enabled", () => {
    const chat = buildUpstreamBody(
      "chat", "gpt-5.2", messages, "sys", 0.2, 100, [], "max",
    );
    expect(chat.reasoning_effort).toBe("xhigh");
    expect(chat.temperature).toBeUndefined();
    expect(chat.max_completion_tokens).toBe(100);

    const responses = buildUpstreamBody(
      "responses", "gpt-5.2", messages, "sys", 0.2, 100, [], "none",
    );
    expect(responses.reasoning).toEqual({ effort: "none" });
    expect(responses.temperature).toBeUndefined();

    const anthropic = buildUpstreamBody(
      "messages", "claude-sonnet-4-20250514", messages, "sys", 0.2, 100, [], "low",
    );
    expect(anthropic.thinking).toEqual({ type: "enabled", budget_tokens: 1024 });
    expect(anthropic.max_tokens).toBe(2048);
    expect(anthropic.temperature).toBeUndefined();

    const high = buildUpstreamBody(
      "messages", "claude-sonnet-4-20250514", messages, "sys", 0.2, 100, [], "high",
    );
    expect(high.thinking).toEqual({ type: "enabled", budget_tokens: 8192 });
    expect(high.max_tokens).toBe(9216);

    const adaptive = buildUpstreamBody("messages", "claude-sonnet-4-6", messages, "sys", 0.2, 100, [], "max");
    expect(adaptive.thinking).toEqual({ type: "adaptive" });
    expect(adaptive.output_config).toEqual({ effort: "max" });
    expect(adaptive.temperature).toBeUndefined();

    const disabled = buildUpstreamBody("messages", "claude-sonnet-4-6", messages, "sys", 0.2, 100, [], "none");
    expect(disabled.thinking).toEqual({ type: "disabled" });
    expect(disabled.output_config).toBeUndefined();

    const auto = buildUpstreamBody("chat", "m", messages, "sys", 0.2, 100, [], "auto");
    expect(auto.reasoning_effort).toBeUndefined();
    expect(auto.temperature).toBe(0.2);
    expect(buildUpstreamBody("chat", "m", messages, "sys", 0.2, 100, [], "high")).toEqual(auto);
    expect(buildUpstreamBody("chat", "gpt-5", messages, "sys", 0.2, 100, [], "max").reasoning_effort).toBeUndefined();
    expect(buildUpstreamBody("chat", "gpt-5.2", messages, "sys", 0.2, 100, [], "low", { reasoning: "off" }).reasoning_effort).toBeUndefined();
  });

  it("uses DeepSeek effort names and toggles by protocol", () => {
    const body = (style: "chat" | "messages" | "responses", effort: "none" | "low" | "max") =>
      buildUpstreamBody(style, "deepseek-flash", messages, "", 0.2, undefined, [], effort);
    expect(body("chat", "none")).toMatchObject({ thinking: { type: "disabled" } });
    expect(body("chat", "none").reasoning_effort).toBeUndefined();
    expect(body("chat", "low")).toMatchObject({ thinking: { type: "enabled" }, reasoning_effort: "low" });
    expect(body("messages", "max")).toMatchObject({ thinking: { type: "enabled" }, output_config: { effort: "max" } });
    expect(body("responses", "max")).toMatchObject({ reasoning: { effort: "max" } });
  });

  it("replays the matching protocol reasoning for a tool step without exposing it to another protocol", () => {
    const history = [
      { role: "user" as const, content: "test" },
      {
        role: "assistant" as const, content: "",
        toolCalls: [{ id: "call_1", name: "test", arguments: "{}" }],
        deepseekReasoning: "fixture",
        responsesReasoning: [{ type: "reasoning" as const, id: "rs_1", summary: [] }],
      },
      { role: "tool" as const, content: "done", toolCallId: "call_1" },
    ];
    const ds = buildUpstreamBody("chat", "deepseek-flash", history, "", 0.2, undefined, [], "high");
    expect(ds.messages).toMatchObject([{}, { reasoning_content: "fixture" }, {}]);
    const other = buildUpstreamBody("chat", "gpt-5.2", history, "", 0.2, undefined, [], "high");
    expect(JSON.stringify(other)).not.toContain("reasoning_content");
    const responses = buildUpstreamBody("responses", "gpt-5.2", history, "", 0.2, undefined, [], "high");
    expect(responses.input).toMatchObject([{}, { type: "reasoning", id: "rs_1" }, { type: "function_call" }, {}]);
  });
});

describe("parseUpstreamDelta", () => {
  it("parses Chat stream deltas", () => {
    expect(
      parseUpstreamDelta(
        { choices: [{ delta: { content: "Hello", reasoning_content: "thinking" } }] },
        "chat",
      ),
    ).toMatchObject({ text: "Hello", reasoning: "thinking", done: false });
    const toolDelta = parseUpstreamDelta(
      {
        choices: [
          {
            delta: {
              tool_calls: [
                { index: 0, id: "c1", function: { name: "list_directory", arguments: '{"directory":' } },
              ],
            },
          },
        ],
      },
      "chat",
    );
    expect(toolDelta.toolCalls).toEqual([
      {
        key: "0",
        id: "c1",
        name: "list_directory",
        argumentsDelta: '{"directory":',
      },
    ]);
    expect(parseUpstreamDelta({ choices: [] }, "chat")).toMatchObject({ text: "", toolCalls: [] });
    expect(parseUpstreamDelta({ choices: [{ delta: { content: "done" } }] }, "chat").done).toBe(false);
  });

  it("parses Anthropic stream events for text, thinking and tool use", () => {
    expect(
      parseUpstreamDelta(
        { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Hi" } },
        "messages",
      ),
    ).toMatchObject({ text: "Hi" });
    expect(
      parseUpstreamDelta(
        { type: "content_block_delta", delta: { type: "thinking_delta", thinking: "hmm" } },
        "messages",
      ),
    ).toMatchObject({ reasoning: "hmm" });
    expect(
      parseUpstreamDelta(
        {
          type: "content_block_start",
          index: 1,
          content_block: { type: "tool_use", id: "tu_1", name: "read_text_file", input: {} },
        },
        "messages",
      ).toolCalls,
    ).toEqual([{ key: "1", id: "tu_1", name: "read_text_file" }]);
    expect(
      parseUpstreamDelta(
        {
          type: "content_block_start",
          index: 1,
          content_block: { type: "tool_use", id: "tu_2", name: "write_text_file", input: { path: "a" } },
        },
        "messages",
      ).toolCalls,
    ).toEqual([
      { key: "1", id: "tu_2", name: "write_text_file", argumentsComplete: '{"path":"a"}' },
    ]);
    expect(
      parseUpstreamDelta(
        { type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: '{"a":' } },
        "messages",
      ).toolCalls,
    ).toEqual([{ key: "1", argumentsDelta: '{"a":' }]);
    expect(parseUpstreamDelta({ type: "message_stop" }, "messages").done).toBe(true);
  });

  it("parses Responses stream events", () => {
    expect(
      parseUpstreamDelta({ type: "response.output_text.delta", delta: "Hello" }, "responses"),
    ).toMatchObject({ text: "Hello" });
    expect(
      parseUpstreamDelta(
        { type: "response.reasoning_summary_text.delta", delta: "why" },
        "responses",
      ),
    ).toMatchObject({ reasoning: "why" });
    expect(
      parseUpstreamDelta(
        {
          type: "response.output_item.added",
          output_index: 0,
          item: { id: "fc_1", call_id: "call_1", type: "function_call", name: "list_directory", arguments: "{}" },
        },
        "responses",
      ).toolCalls,
    ).toEqual([
      { key: "fc_1", id: "call_1", name: "list_directory", argumentsDelta: "{}" },
    ]);
    expect(
      parseUpstreamDelta(
        { type: "response.function_call_arguments.delta", item_id: "fc_1", delta: '{"directory":' },
        "responses",
      ).toolCalls,
    ).toEqual([{ key: "fc_1", argumentsDelta: '{"directory":' }]);
    expect(
      parseUpstreamDelta(
        { type: "response.function_call_arguments.done", item_id: "fc_1", arguments: '{"directory":"Docs"}' },
        "responses",
      ).toolCalls,
    ).toEqual([{ key: "fc_1", argumentsComplete: '{"directory":"Docs"}' }]);
    expect(parseUpstreamDelta({ type: "response.completed" }, "responses").done).toBe(true);
  });

  it("surfaces errors from all styles", () => {
    expect(
      parseUpstreamDelta({ type: "error", error: { message: "bad key" } }, "messages"),
    ).toMatchObject({ error: "bad key" });
    expect(extractUpstreamError({ error: { message: "oops" } })).toBe("oops");
    expect(extractUpstreamError({ error: "plain" })).toBe("plain");
    expect(extractUpstreamError({ response: { error: { message: "nested" } } })).toBe("nested");
    expect(extractUpstreamError({})).toBe("");
  });
});

describe("non-streamed extraction", () => {
  it("extracts full text for all styles", () => {
    expect(
      extractFullText(
        { choices: [{ message: { content: "hello" } }] },
        "chat",
      ),
    ).toBe("hello");
    expect(
      extractFullText(
        { content: [{ type: "text", text: "a" }, { type: "text", text: "b" }] },
        "messages",
      ),
    ).toBe("ab");
    expect(
      extractFullText(
        {
          output: [
            { type: "reasoning", content: [{ type: "summary_text", text: "ignore" }] },
            { type: "message", content: [{ type: "output_text", text: "answer" }] },
          ],
        },
        "responses",
      ),
    ).toBe("answer");
    expect(extractFullText({ output_text: "direct" }, "responses")).toBe("direct");
  });

  it("extracts reasoning for all styles", () => {
    expect(
      extractFullReasoning({ choices: [{ message: { reasoning_content: "think" } }] }, "chat"),
    ).toBe("think");
    expect(
      extractFullReasoning(
        {
          content: [
            { type: "thinking", thinking: "t1" },
            { type: "text", text: "ignore" },
          ],
        },
        "messages",
      ),
    ).toBe("t1");
    expect(
      extractFullReasoning(
        { output: [{ type: "reasoning", summary: [{ text: "s1" }] }] },
        "responses",
      ),
    ).toBe("s1");
  });

  it("extracts tool calls for all styles", () => {
    expect(
      extractFullToolCalls(
        {
          choices: [
            {
              message: {
                tool_calls: [
                  { id: "c1", function: { name: "list_directory", arguments: '{"directory":"D"}' } },
                ],
              },
            },
          ],
        },
        "chat",
      ),
    ).toEqual([{ id: "c1", name: "list_directory", arguments: '{"directory":"D"}' }]);
    expect(
      extractFullToolCalls(
        { content: [{ type: "tool_use", id: "tu", name: "write_text_file", input: { path: "a" } }] },
        "messages",
      ),
    ).toEqual([{ id: "tu", name: "write_text_file", arguments: '{"path":"a"}' }]);
    expect(
      extractFullToolCalls(
        {
          output: [
            { type: "reasoning", summary: [] },
            { type: "function_call", call_id: "call_1", name: "read_text_file", arguments: '{"path":"x"}' },
          ],
        },
        "responses",
      ),
    ).toEqual([{ id: "call_1", name: "read_text_file", arguments: '{"path":"x"}' }]);
    expect(extractFullToolCalls({}, "chat")).toEqual([]);
  });
});

describe("public error messages", () => {
  it("maps upstream statuses to user-safe messages", () => {
    expect(publicUpstreamMessage(401)).toEqual({
      status: 502,
      message: "服务商鉴权失败，请到「设置 → 服务商」检查 API Key 和接口地址。",
    });
    expect(publicUpstreamMessage(403).status).toBe(502);
    expect(publicUpstreamMessage(429).status).toBe(429);
    expect(publicUpstreamMessage(400).status).toBe(400);
    expect(publicUpstreamMessage(422).status).toBe(400);
    expect(publicUpstreamMessage(404).status).toBe(404);
    expect(publicUpstreamMessage(500).status).toBe(502);
  });
});
