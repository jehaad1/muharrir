/**
 * Reference AI proxy (Web-standard `Request → Response`, so it runs as a Next.js route handler, a Convex HTTP action,
 * a Cloudflare Worker or Node 20): the ONLY place the OpenRouter key exists. It authenticates the user, enforces a
 * model allow-list, caps tokens, rate-limits per user and streams the upstream SSE back untouched.
 *
 * ```ts
 * // app/api/ai/route.ts (Next.js)
 * export const POST = createAiProxy({
 *   apiKey: () => process.env.OPENROUTER_API_KEY,
 *   authenticate: async (req) => verifyClerkJwt(req.headers.get("authorization")),
 *   allowedModels: ["<model-a>", "<model-b>"],
 * });
 * ```
 */

/** The authenticated caller. */
export interface AiCaller {
  readonly userId: string;
}

/** Options of {@link createAiProxy}. */
export interface AiProxyOptions {
  /** Read the key on every request from the server environment; never import it into client code. */
  readonly apiKey: () => string | undefined;
  /** Verify the caller (e.g. a Clerk JWT). Return `null` to refuse. */
  readonly authenticate: (req: Request) => Promise<AiCaller | null> | AiCaller | null;
  /** Models the caller may use (every entry of `model`/`models` must be listed). */
  readonly allowedModels: readonly string[] | ((caller: AiCaller) => readonly string[]);
  /** Per-user sliding window (default 30 requests / minute). */
  readonly rateLimit?: { readonly limit: number; readonly windowMs: number };
  /** Upper bound for `max_tokens` (default 4096). */
  readonly maxTokensCap?: number;
  /** Reject request bodies above this size (default 262144 bytes). */
  readonly maxBodyBytes?: number;
  readonly upstream?: string;
  /** Sent as `HTTP-Referer` / `X-Title` (OpenRouter attribution). */
  readonly appUrl?: string;
  readonly appName?: string;
  /** Called after a request was accepted (metrics, billing); never receives content. */
  readonly onRequest?: (info: {
    readonly userId: string;
    readonly model: string;
    readonly requestId: string | null;
  }) => void;
  readonly fetch?: typeof fetch;
  readonly clock?: () => number;
}

// module-state-ok: immutable allow-list
const FORWARDED = new Set([
  "model",
  "models",
  "messages",
  "tools",
  "tool_choice",
  "stream",
  "stream_options",
  "temperature",
  "max_tokens",
  "response_format",
]);

const json = (
  status: number,
  body: Record<string, unknown>,
  headers: Record<string, string> = {},
): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });

/** Create the proxy handler. Refuses everything it does not understand; forwards only whitelisted fields. */
export function createAiProxy(options: AiProxyOptions): (req: Request) => Promise<Response> {
  const clock = options.clock ?? Date.now;
  const limit = options.rateLimit ?? { limit: 30, windowMs: 60_000 };
  // Per-proxy instance state (one handler per deployment), not module state.
  const hits = new Map<string, number[]>();
  const doFetch = options.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  return async (req) => {
    if (req.method !== "POST") return json(405, { error: "method_not_allowed" }, { allow: "POST" });
    let caller: AiCaller | null = null;
    try {
      caller = await options.authenticate(req);
    } catch {
      // A check that fails is not a pass, and its error is nobody else's business.
    }
    if (!caller) return json(401, { error: "unauthorized" });
    const key = options.apiKey();
    if (!key) return json(500, { error: "not_configured" });

    const now = clock();
    const recent = (hits.get(caller.userId) ?? []).filter((t) => now - t < limit.windowMs);
    if (recent.length >= limit.limit) {
      const retry = Math.max(1, Math.ceil(((recent[0] ?? now) + limit.windowMs - now) / 1000));
      return json(429, { error: "rate_limited" }, { "retry-after": String(retry) });
    }

    if (Number(req.headers.get("content-length") ?? 0) > (options.maxBodyBytes ?? 262_144))
      return json(413, { error: "too_large" });
    const text = await req.text();
    if (new TextEncoder().encode(text).length > (options.maxBodyBytes ?? 262_144))
      return json(413, { error: "too_large" });
    let input: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(text);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
        throw new Error("not an object");
      input = parsed as Record<string, unknown>; // as-ok: checked to be a plain object above
    } catch {
      return json(400, { error: "bad_request" });
    }
    const allowed = new Set(
      typeof options.allowedModels === "function"
        ? options.allowedModels(caller)
        : options.allowedModels,
    );
    const requested = [input["model"], ...(Array.isArray(input["models"]) ? input["models"] : [])];
    if (
      typeof input["model"] !== "string" ||
      requested.some((m) => typeof m !== "string" || !allowed.has(m))
    )
      return json(403, { error: "model_not_allowed" });
    if (!Array.isArray(input["messages"]) || input["messages"].length === 0)
      return json(400, { error: "bad_request" });

    const body: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input)) if (FORWARDED.has(k)) body[k] = v;
    body["stream"] = true;
    const cap = options.maxTokensCap ?? 4096;
    body["max_tokens"] =
      typeof body["max_tokens"] === "number" ? Math.min(Math.max(1, body["max_tokens"]), cap) : cap;

    // People who are gone do not stay in memory.
    if (hits.size > 1000)
      for (const [id, times] of hits)
        if (now - (times[times.length - 1] ?? 0) >= limit.windowMs) hits.delete(id);
    recent.push(now);
    hits.set(caller.userId, recent);
    options.onRequest?.({
      userId: caller.userId,
      model: input["model"],
      requestId: req.headers.get("x-muharrir-request-id"),
    });

    let upstream: Response;
    try {
      upstream = await doFetch(
        options.upstream ?? "https://openrouter.ai/api/v1/chat/completions",
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${key}`,
            ...(options.appUrl ? { "http-referer": options.appUrl } : {}),
            ...(options.appName ? { "x-title": options.appName } : {}),
          },
          body: JSON.stringify(body),
          signal: req.signal,
        },
      );
    } catch {
      return json(502, { error: "upstream_unreachable" });
    }
    if (!upstream.ok) {
      // The client's token was fine: an upstream 401/403 is OUR configuration problem, never the user's.
      const status = upstream.status === 401 || upstream.status === 403 ? 502 : upstream.status;
      const retry = upstream.headers.get("retry-after");
      return json(status, { error: "upstream_error" }, retry ? { "retry-after": retry } : {});
    }
    return new Response(upstream.body, {
      status: 200,
      headers: {
        "content-type": "text/event-stream",
        "cache-control": "no-store",
        "x-accel-buffering": "no",
      },
    });
  };
}
