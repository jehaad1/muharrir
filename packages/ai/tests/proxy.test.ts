import { describe, expect, it } from "vitest";
import { createAiProxy } from "../src/server.ts";
import { chunk, DONE, finish, mockFetch, sseResponse } from "./mock-sse.ts";

const SECRET = "sk-or-v1-SECRET";
function setup(over: Record<string, unknown> = {}) {
  const up = mockFetch(() => sseResponse(chunk({ content: "hi" }) + finish("stop") + DONE));
  let now = 1_000;
  const used: unknown[] = [];
  const handler = createAiProxy({
    apiKey: () => SECRET,
    authenticate: (req) =>
      req.headers.get("authorization") === "Bearer good" ? { userId: "u1" } : null,
    allowedModels: ["m/a", "m/b"],
    fetch: up.fetch,
    clock: () => now,
    rateLimit: { limit: 2, windowMs: 60_000 },
    onRequest: (i) => used.push(i),
    ...over,
  });
  const call = (
    body: unknown,
    headers: Record<string, string> = { authorization: "Bearer good" },
    method = "POST",
  ) =>
    handler(
      new Request("https://app.test/api/ai", {
        method,
        headers,
        body: method === "POST" ? JSON.stringify(body) : null,
      }),
    );
  return { call, up, used, tick: (ms: number) => (now += ms) };
}
const ok = { model: "m/a", messages: [{ role: "user", content: "x" }] };

describe("EC-AI AI proxy", () => {
  it("EC-AIX-07 injects the key server-side, strips client auth, forwards only whitelisted fields, streams SSE back", async () => {
    const s = setup();
    const res = await s.call(
      { ...ok, usage: { evil: 1 }, provider: { order: ["x"] }, stream: false, max_tokens: 999_999 },
      { authorization: "Bearer good", "x-muharrir-request-id": "r9" },
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    expect(await res.text()).toContain("hi");
    const sent = s.up.calls[0];
    expect(((sent?.init.headers ?? {}) as Record<string, string>)["authorization"]).toBe(
      `Bearer ${SECRET}`,
    );
    expect(Object.keys(sent?.body ?? {}).sort()).toEqual([
      "max_tokens",
      "messages",
      "model",
      "stream",
    ]);
    expect(sent?.body["stream"]).toBe(true);
    expect(sent?.body["max_tokens"]).toBe(4096);
    expect(s.used).toEqual([{ userId: "u1", model: "m/a", requestId: "r9" }]);
  });

  it("the secret never appears in any response", async () => {
    const s = setup();
    for (const r of [
      await s.call(ok),
      await s.call(ok, {}),
      await s.call({ model: "evil/x", messages: [1] }),
    ]) {
      expect(await r.text()).not.toContain(SECRET);
    }
  });

  it("EC-AIX-08 refuses: unauthenticated 401, wrong method 405, model not allowed 403 (incl. fallbacks), bad body 400, too large 413", async () => {
    const s = setup({ maxBodyBytes: 500 });
    expect((await s.call(ok, {})).status).toBe(401);
    expect((await s.call(ok, { authorization: "Bearer good" }, "GET")).status).toBe(405);
    expect((await s.call({ ...ok, model: "m/evil" })).status).toBe(403);
    expect((await s.call({ ...ok, models: ["m/a", "m/evil"] })).status).toBe(403);
    expect((await s.call({ model: "m/a" })).status).toBe(400);
    expect(
      (await s.call({ ...ok, messages: [{ role: "user", content: "y".repeat(2000) }] })).status,
    ).toBe(413);
    expect(s.up.calls).toHaveLength(0);
  });

  it("EC-AIX-09 rate limit per user with Retry-After; the window slides", async () => {
    const s = setup();
    expect((await s.call(ok)).status).toBe(200);
    expect((await s.call(ok)).status).toBe(200);
    const limited = await s.call(ok);
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
    s.tick(61_000);
    expect((await s.call(ok)).status).toBe(200);
  });

  it("upstream auth problems are OUR error (502), 429/402 pass through, unreachable is 502, unconfigured key is 500", async () => {
    for (const [status, expected] of [
      [401, 502],
      [403, 502],
      [429, 429],
      [402, 402],
      [500, 500],
    ] as const) {
      const s = setup({ fetch: mockFetch(() => new Response("x", { status })).fetch });
      expect((await s.call(ok)).status).toBe(expected);
    }
    expect(
      (await setup({ fetch: (() => Promise.reject(new Error("down"))) as typeof fetch }).call(ok))
        .status,
    ).toBe(502);
    expect((await setup({ apiKey: () => undefined }).call(ok)).status).toBe(500);
  });
});
