import { describe, expect, it } from "vitest";
import { type AIRequest, collect, createSseParser, openRouter } from "../src/index.ts";
import { chunk, DONE, finish, KEEPALIVE, mockFetch, sseResponse, usage } from "./mock-sse.ts";

const req = (over: Partial<AIRequest> = {}): AIRequest => ({
  requestId: "r1",
  feature: "menu",
  messages: [{ role: "user", content: "hi" }],
  ...over,
});
const provider = (fetchImpl: typeof fetch, extra: Record<string, unknown> = {}) =>
  openRouter({
    endpoint: "/api/ai",
    models: { menu: "m/menu", default: "m/default" },
    fetch: fetchImpl,
    ...extra,
  });
const run = async (
  p: ReturnType<typeof provider>,
  r: AIRequest = req(),
  signal = new AbortController().signal,
) => {
  const events = [];
  for await (const e of p.stream(r, { signal })) events.push(e);
  return events;
};

describe("SSE parser", () => {
  it("drops keep-alive comments, joins data lines, survives any chunking and CRLF", () => {
    const text = `${KEEPALIVE}event: x\r\ndata: one\r\ndata: two\r\n\r\ndata: 3\n\n`;
    for (const size of [1, 2, 3, 5, 100]) {
      const p = createSseParser();
      const out = [];
      for (let i = 0; i < text.length; i += size) out.push(...p.push(text.slice(i, i + size)));
      out.push(...p.end());
      expect(out).toEqual([
        { event: "x", data: "one\ntwo" },
        { event: null, data: "3" },
      ]);
    }
  });

  it("decodes UTF-8 sequences split across byte chunks", () => {
    const bytes = new TextEncoder().encode("data: مرحبا 👨‍👩‍👧\n\n");
    const p = createSseParser();
    const out = [];
    for (const b of bytes) out.push(...p.push(new Uint8Array([b])));
    expect(out).toEqual([{ event: null, data: "مرحبا 👨‍👩‍👧" }]);
  });
});

describe("EC-AI-04 EC-AI-05 openRouter adapter (mock SSE)", () => {
  it("EC-AIX-01 streams text deltas, usage and finish in the typed protocol", async () => {
    const { fetch, calls } = mockFetch(() =>
      sseResponse(
        KEEPALIVE +
          chunk({ content: "Hel" }) +
          chunk({ content: "lo ✨" }) +
          finish("stop") +
          usage(11, 4, 0.0002) +
          DONE,
        5,
      ),
    );
    const events = await run(provider(fetch));
    expect(events[0]).toEqual({ type: "start", requestId: "r1", model: "m/menu" });
    const r = await collect(
      (async function* () {
        yield* events;
      })(),
    );
    expect(r.text).toBe("Hello ✨");
    expect(r.usage).toEqual({ promptTokens: 11, completionTokens: 4, costUsd: 0.0002 });
    expect(r.finish).toBe("stop");
    expect(events.map((e) => e.type)).toEqual(["start", "text", "text", "usage", "finish"]);
    // request shape
    const body = calls[0]?.body as Record<string, unknown>;
    expect(body["stream"]).toBe(true);
    expect(body["stream_options"]).toEqual({ include_usage: true });
    expect(body["model"]).toBe("m/menu");
  });

  it("EC-AIX-02 multi-tool-call deltas are accumulated by index and emitted once, parsed", async () => {
    const frames =
      chunk({
        tool_calls: [
          { index: 0, id: "c1", function: { name: "insert_", arguments: '{"position":' } },
        ],
      }) +
      chunk({
        tool_calls: [
          { index: 1, id: "c2", function: { name: "delete_blocks", arguments: '{"ids":["a"' } },
        ],
      }) +
      chunk({
        tool_calls: [
          { index: 0, function: { name: "blocks", arguments: '{"after":"x"},"markdown":"hi"}' } },
        ],
      }) +
      chunk({ tool_calls: [{ index: 1, function: { arguments: "]}" } }] }) +
      finish("tool_calls") +
      DONE;
    const { fetch } = mockFetch(() => sseResponse(frames, [3, 11, 2]));
    const events = await run(provider(fetch));
    const calls = events.filter((e) => e.type === "tool_call");
    expect(calls).toEqual([
      {
        type: "tool_call",
        id: "c1",
        name: "insert_blocks",
        args: { position: { after: "x" }, markdown: "hi" },
      },
      { type: "tool_call", id: "c2", name: "delete_blocks", args: { ids: ["a"] } },
    ]);
    expect(events.at(-1)).toEqual({ type: "finish", reason: "tool_calls" });
  });

  it("invalid tool arguments become E_AI_BAD_OUTPUT (never thrown, nothing executed)", async () => {
    const frames =
      chunk({ tool_calls: [{ index: 0, id: "c1", function: { name: "t", arguments: "{oops" } }] }) +
      finish("tool_calls") +
      DONE;
    const { fetch } = mockFetch(() => sseResponse(frames));
    const events = await run(provider(fetch));
    const last = events.at(-1);
    expect(last?.type).toBe("error");
    if (last?.type === "error") expect(last.error.code).toBe("E_AI_BAD_OUTPUT");
    expect(events.some((e) => e.type === "tool_call")).toBe(false);
  });

  it("EC-AIX-03 a mid-stream error chunk ends the stream with a typed error (partial text kept)", async () => {
    const frames =
      chunk({ content: "partial" }) +
      `data: ${JSON.stringify({ error: { code: 502, message: "upstream died" } })}\n\n`;
    const { fetch } = mockFetch(() => sseResponse(frames));
    const events = await run(provider(fetch));
    expect(events.map((e) => e.type)).toEqual(["start", "text", "error"]);
    const err = events.at(-1);
    if (err?.type === "error") {
      expect(err.error.code).toBe("E_AI_FAILED");
      expect(err.error.message).toContain("upstream died");
    }
  });

  it("finish_reason error and malformed JSON chunks are errors too", async () => {
    for (const frames of [chunk({ content: "x" }) + finish("error"), "data: {not json\n\n"]) {
      const events = await run(provider(mockFetch(() => sseResponse(frames)).fetch));
      expect(events.at(-1)?.type).toBe("error");
    }
  });

  it("EC-AIX-04 HTTP failures map to typed codes (retryAfterMs when given)", async () => {
    const cases: [number, string, Record<string, string>][] = [
      [401, "E_AI_UNAUTHORIZED", {}],
      [402, "E_AI_QUOTA", {}],
      [429, "E_AI_RATE_LIMITED", { "retry-after": "12" }],
      [503, "E_AI_FAILED", {}],
    ];
    for (const [status, code, headers] of cases) {
      const { fetch } = mockFetch(() => new Response("nope", { status, headers }));
      const events = await run(provider(fetch));
      expect(events).toHaveLength(1);
      const e = events[0];
      if (e?.type !== "error") throw new Error("expected error");
      expect(e.error.code).toBe(code);
      if (status === 429) expect(e.error.details?.["retryAfterMs"]).toBe(12_000);
    }
  });

  it("EC-AIX-05 aborting cancels the fetch and ends with finish:aborted (no error)", async () => {
    const ac = new AbortController();
    const { fetch } = mockFetch((_b, init) => {
      const body = new ReadableStream<Uint8Array>({
        start(c) {
          c.enqueue(new TextEncoder().encode(chunk({ content: "a" })));
          init.signal?.addEventListener("abort", () =>
            c.error(new DOMException("aborted", "AbortError")),
          );
        },
      });
      return new Response(body, { status: 200 });
    });
    const events = [];
    for await (const e of provider(fetch).stream(req(), { signal: ac.signal })) {
      events.push(e);
      if (e.type === "text") ac.abort();
    }
    expect(events.at(-1)).toEqual({ type: "finish", reason: "aborted" });
    expect(events.some((e) => e.type === "error")).toBe(false);
  });

  it("network failure is E_AI_FAILED, not an exception", async () => {
    const events = await run(
      provider((() => Promise.reject(new Error("offline"))) as typeof fetch),
    );
    const e = events[0];
    expect(e?.type === "error" && e.error.code).toBe("E_AI_FAILED");
  });

  it("EC-AIX-06 the key can never be in the client: an endpoint at openrouter.ai is refused, auth is the user's token only", async () => {
    expect(() =>
      openRouter({
        endpoint: "https://openrouter.ai/api/v1/chat/completions",
        models: { default: "m" },
      }),
    ).toThrow(/proxy/);
    expect(() =>
      openRouter({ endpoint: "https://api.openrouter.ai/x", models: { default: "m" } }),
    ).toThrow(/proxy/);
    const { fetch, calls } = mockFetch(() =>
      sseResponse(chunk({ content: "k" }) + finish("stop") + DONE),
    );
    await run(provider(fetch, { getAuthToken: async () => "user-jwt" }));
    const headers = calls[0]?.init.headers as Record<string, string>;
    expect(headers["authorization"]).toBe("Bearer user-jwt");
    expect(JSON.stringify(calls[0])).not.toMatch(/sk-or-/);
  });

  it("no model configured for a feature is a typed error; fallbacks use OpenRouter `models` routing; tools/messages are wired", async () => {
    const none = openRouter({
      endpoint: "/p",
      models: { ghost: "g" },
      fetch: mockFetch(() => sseResponse(DONE)).fetch,
    });
    const e = await run(none as ReturnType<typeof provider>);
    expect(e[0]?.type).toBe("error");
    const { fetch, calls } = mockFetch(() =>
      sseResponse(chunk({ content: "ok" }) + finish("stop") + DONE),
    );
    await run(
      provider(fetch, { fallbackModels: { menu: ["m/alt"] } }),
      req({
        tools: [{ name: "t", description: "d", inputSchema: { type: "object" } }],
        messages: [
          { role: "user", content: "go" },
          { role: "assistant", content: "", toolCalls: [{ id: "c1", name: "t", args: { a: 1 } }] },
          { role: "tool", toolCallId: "c1", content: '{"ok":true}' },
        ],
        temperature: 0.2,
        maxTokens: 50,
      }),
    );
    const body = calls[0]?.body as Record<string, unknown>;
    expect(body["models"]).toEqual(["m/menu", "m/alt"]);
    expect(body["temperature"]).toBe(0.2);
    expect(body["max_tokens"]).toBe(50);
    expect((body["tools"] as { function: { name: string } }[])[0]?.function.name).toBe("t");
    const msgs = body["messages"] as Record<string, unknown>[];
    expect(msgs[1]).toMatchObject({
      role: "assistant",
      content: null,
      tool_calls: [{ id: "c1", type: "function", function: { name: "t", arguments: '{"a":1}' } }],
    });
    expect(msgs[2]).toMatchObject({ role: "tool", tool_call_id: "c1" });
  });

  it("random chunk sizes never change the result (property)", async () => {
    const frames =
      KEEPALIVE +
      chunk({ content: "مرحبا " }) +
      chunk({ content: "world 👨‍👩‍👧" }) +
      finish("stop") +
      usage(1, 2) +
      DONE;
    let reference = "";
    for (let seed = 1; seed <= 40; seed++) {
      const sizes = Array.from({ length: 5 }, (_, i) => 1 + ((seed * 7 + i * 13) % 17));
      const r = await collect(
        provider(mockFetch(() => sseResponse(frames, sizes)).fetch).stream(req(), {
          signal: new AbortController().signal,
        }),
      );
      if (seed === 1) reference = r.text;
      expect(r.text).toBe(reference);
      expect(r.finish).toBe("stop");
    }
    expect(reference).toBe("مرحبا world 👨‍👩‍👧");
  });
});
