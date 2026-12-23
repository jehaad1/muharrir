/** Test helpers: reproduce OpenRouter's SSE framing without a network. */
const enc = new TextEncoder();

export const chunk = (
  delta: Record<string, unknown>,
  extra: Record<string, unknown> = {},
): string =>
  `data: ${JSON.stringify({ id: "gen-1", model: "test/model", choices: [{ index: 0, delta, finish_reason: null }], ...extra })}\n\n`;
export const finish = (reason: string): string =>
  `data: ${JSON.stringify({ id: "gen-1", choices: [{ index: 0, delta: {}, finish_reason: reason }] })}\n\n`;
export const usage = (p: number, c: number, cost?: number): string =>
  `data: ${JSON.stringify({ id: "gen-1", choices: [], usage: { prompt_tokens: p, completion_tokens: c, ...(cost !== undefined ? { cost } : {}) } })}\n\n`;
export const DONE = "data: [DONE]\n\n";
export const KEEPALIVE = ": OPENROUTER PROCESSING\n\n";

/** A streaming `Response` whose body arrives in the given byte chunks (split anywhere, even mid-UTF-8). */
export function sseResponse(
  frames: string,
  sizes: number | number[] = 7,
  init: ResponseInit = {},
): Response {
  const bytes = enc.encode(frames);
  const parts: Uint8Array[] = [];
  let at = 0;
  let i = 0;
  while (at < bytes.length) {
    const size = Array.isArray(sizes) ? (sizes[i++ % sizes.length] ?? 7) : sizes;
    parts.push(bytes.slice(at, at + size));
    at += size;
  }
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      const next = parts.shift();
      if (next) controller.enqueue(next);
      else controller.close();
    },
  });
  return new Response(body, {
    status: 200,
    headers: { "content-type": "text/event-stream" },
    ...init,
  });
}

/** A fetch that records requests and replies with `make(request)`. */
export function mockFetch(
  make: (body: Record<string, unknown>, init: RequestInit) => Response | Promise<Response>,
): {
  fetch: typeof fetch;
  calls: { url: string; init: RequestInit; body: Record<string, unknown> }[];
} {
  const calls: { url: string; init: RequestInit; body: Record<string, unknown> }[] = [];
  const f = (async (url: string | URL | Request, init: RequestInit = {}) => {
    const body = JSON.parse(String(init.body ?? "{}")) as Record<string, unknown>;
    calls.push({ url: String(url), init, body });
    return make(body, init);
  }) as typeof fetch;
  return { fetch: f, calls };
}
