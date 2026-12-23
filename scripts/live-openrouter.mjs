#!/usr/bin/env node
// Run the AI package against the real OpenRouter, through the proxy of this repository.
//
//   OPENROUTER_API_KEY=sk-or-... MUHARRIR_AI_MODEL=<a tool-capable model id> node scripts/live-openrouter.mjs
//
// What it does: starts a local HTTP server that wraps `createAiProxy` (the key stays in THIS process, exactly like in
// your Next route / Convex action), then drives `openRouter(...)` against it and checks streaming, usage, tool calls,
// abort and the error mapping. Nothing is written anywhere; the key is never printed. Build first: `npm run build`.
import { createServer } from "node:http";

const key = process.env.OPENROUTER_API_KEY;
const model = process.env.MUHARRIR_AI_MODEL;
if (!key || !model) {
  console.error(
    "Set OPENROUTER_API_KEY and MUHARRIR_AI_MODEL (a model id that supports tool calling).",
  );
  process.exit(2);
}
const { openRouter, collect } = await import("../packages/ai/dist/index.js");
const { createAiProxy } = await import("../packages/ai/dist/server.js");

const proxy = createAiProxy({
  apiKey: () => key,
  authenticate: (req) =>
    req.headers.get("authorization") === "Bearer local-test" ? { userId: "tester" } : null,
  allowedModels: [model],
  maxTokensCap: 256,
  appName: "Muharrir live check",
  ...(process.env.MUHARRIR_AI_UPSTREAM ? { upstream: process.env.MUHARRIR_AI_UPSTREAM } : {}), // tests only: a local mock instead of openrouter.ai
});
const server = createServer(async (nodeReq, nodeRes) => {
  const chunks = [];
  for await (const c of nodeReq) chunks.push(c);
  const request = new Request(`http://localhost${nodeReq.url}`, {
    method: nodeReq.method,
    headers: nodeReq.headers,
    body: nodeReq.method === "POST" ? Buffer.concat(chunks) : undefined,
  });
  const response = await proxy(request);
  nodeRes.writeHead(response.status, Object.fromEntries(response.headers));
  if (!response.body) return nodeRes.end();
  const reader = response.body.getReader();
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    nodeRes.write(value);
  }
  nodeRes.end();
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const { port } = server.address();
const provider = openRouter({
  endpoint: `http://127.0.0.1:${port}/api/ai`,
  getAuthToken: () => "local-test",
  models: { default: model },
});

const results = [];
const check = async (name, fn) => {
  const t0 = Date.now();
  try {
    const detail = await fn();
    results.push({ name, ok: true, ms: Date.now() - t0, detail });
  } catch (error) {
    results.push({ name, ok: false, ms: Date.now() - t0, detail: String(error?.message ?? error) });
  }
};
const signal = () => new AbortController().signal;
const base = { requestId: "live", feature: "menu" };
const assert = (cond, msg) => {
  if (!cond) throw new Error(msg);
};

await check("streams text with usage and a finish reason", async () => {
  const events = [];
  for await (const e of provider.stream(
    {
      ...base,
      messages: [{ role: "user", content: "Reply with exactly: pong" }],
      maxTokens: 20,
      temperature: 0,
    },
    { signal: signal() },
  ))
    events.push(e);
  const r = await collect(
    (async function* () {
      yield* events;
    })(),
  );
  assert(!r.error, `error event: ${r.error?.code} ${r.error?.message}`);
  assert(events[0]?.type === "start", "no start event");
  assert(r.text.toLowerCase().includes("pong"), `unexpected text: ${JSON.stringify(r.text)}`);
  assert(r.finish, "no finish event");
  return `${events.length} events, ${r.usage ? `${r.usage.promptTokens}+${r.usage.completionTokens} tokens` : "no usage chunk"}${r.usage?.costUsd !== undefined ? `, $${r.usage.costUsd}` : ""}`;
});

await check("tool call arrives once, parsed", async () => {
  const r = await collect(
    provider.stream(
      {
        ...base,
        feature: "agent",
        messages: [{ role: "user", content: "Call the tool get_outline now." }],
        tools: [
          {
            name: "get_outline",
            description: "List the headings of the document.",
            inputSchema: { type: "object", properties: {}, additionalProperties: false },
          },
        ],
        maxTokens: 60,
      },
      { signal: signal() },
    ),
  );
  assert(!r.error, `error event: ${r.error?.code} ${r.error?.message}`);
  assert(
    r.toolCalls.length === 1 && r.toolCalls[0].name === "get_outline",
    `tool calls: ${JSON.stringify(r.toolCalls)}`,
  );
  assert(r.finish === "tool_calls", `finish: ${r.finish}`);
  return `args ${JSON.stringify(r.toolCalls[0].args)}`;
});

await check("abort stops the stream with finish:aborted", async () => {
  const ac = new AbortController();
  const events = [];
  for await (const e of provider.stream(
    {
      ...base,
      messages: [{ role: "user", content: "Count from 1 to 200, one number per line." }],
      maxTokens: 200,
    },
    { signal: ac.signal },
  )) {
    events.push(e);
    if (e.type === "text" && events.length > 2) ac.abort();
  }
  const last = events.at(-1);
  assert(
    last?.type === "finish" && last.reason === "aborted",
    `last event: ${JSON.stringify(last)}`,
  );
  return `${events.length} events before abort`;
});

await check("a model outside the allow-list is refused by the proxy (403)", async () => {
  const bad = openRouter({
    endpoint: `http://127.0.0.1:${port}/api/ai`,
    getAuthToken: () => "local-test",
    models: { default: "not/allowed" },
  });
  const r = await collect(
    bad.stream({ ...base, messages: [{ role: "user", content: "hi" }] }, { signal: signal() }),
  );
  assert(r.error, "expected an error");
  return r.error.code;
});

await check("no/invalid token → E_AI_UNAUTHORIZED", async () => {
  const anon = openRouter({
    endpoint: `http://127.0.0.1:${port}/api/ai`,
    models: { default: model },
  });
  const r = await collect(
    anon.stream({ ...base, messages: [{ role: "user", content: "hi" }] }, { signal: signal() }),
  );
  assert(r.error?.code === "E_AI_UNAUTHORIZED", `got ${r.error?.code}`);
  return r.error.code;
});

server.close();
console.log("\nMuharrir ⇄ OpenRouter live check");
for (const r of results)
  console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name}  (${r.ms} ms)  ${r.detail}`);
const failed = results.filter((r) => !r.ok).length;
console.log(failed === 0 ? "\nAll checks passed." : `\n${failed} check(s) failed.`);
process.exit(failed === 0 ? 0 : 1);
