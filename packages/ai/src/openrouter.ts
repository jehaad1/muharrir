import { MuharrirError, type MuharrirErrorCode } from "@muharrir/core";
import type {
  AIFeature,
  AIMessage,
  AIProvider,
  AIRequest,
  AIStreamEvent,
  FinishReason,
} from "./protocol.ts";
import { createSseParser } from "./sse.ts";

/** Options of {@link openRouter}. */
export interface OpenRouterOptions {
  /**
   * YOUR proxy (a Next route handler or Convex HTTP action, see `@muharrir/ai/server`), never openrouter.ai itself: the
   * API key lives only behind it. The library refuses an endpoint that points at OpenRouter directly.
   */
  readonly endpoint: string;
  /** Short-lived user token for the proxy (e.g. a Clerk JWT). Called per request; may be async. */
  readonly getAuthToken?: () => string | null | Promise<string | null>;
  /** Models per feature (the host chooses: no model id is hard-coded here). `default` covers the rest. */
  readonly models: Partial<Record<AIFeature | "default", string>>;
  /** Tried in order when the primary model is unavailable (OpenRouter `models` routing). */
  readonly fallbackModels?: Partial<Record<AIFeature, readonly string[]>>;
  readonly headers?: Readonly<Record<string, string>>;
  /** Injectable for tests and native hosts. */
  readonly fetch?: typeof fetch;
}

interface Chunk {
  model?: string;
  choices?: {
    delta?: {
      content?: string | null;
      reasoning?: string | null;
      tool_calls?: {
        index?: number;
        id?: string;
        function?: { name?: string; arguments?: string };
      }[];
    };
    finish_reason?: string | null;
  }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number };
  error?: { code?: number | string; message?: string };
}

const fail = (
  code: MuharrirErrorCode,
  message: string,
  details?: Record<string, unknown>,
): AIStreamEvent => ({
  type: "error",
  error: new MuharrirError(code, message, details),
});

/** `Retry-After` in ms: seconds or a date (both are allowed). */
function retryAfterOf(value: string | null): number | undefined {
  if (!value) return undefined;
  if (/^\d+$/.test(value)) return Number(value) * 1000;
  const at = Date.parse(value);
  return Number.isNaN(at) ? undefined : Math.max(0, at - Date.now());
}

/** OpenRouter itself, however it is written (port, user, no protocol, a dot at the end). */
function isOpenRouter(endpoint: string): boolean {
  try {
    const { hostname } = new URL(endpoint, "http://same.origin");
    return /(^|\.)openrouter\.ai\.?$/i.test(hostname);
  } catch {
    return false;
  }
}

/** Every OpenRouter key starts like this: one that turns up in the browser is refused, not sent. */
const looksLikeKey = (value: string | null | undefined): boolean => /\bsk-or-/i.test(value ?? "");

/** Map an HTTP status of the proxy/OpenRouter to a typed error. */
function httpError(status: number, retryAfter: string | null, body: string): AIStreamEvent {
  const retryAfterMs = retryAfterOf(retryAfter);
  const base = { status, ...(retryAfterMs !== undefined ? { retryAfterMs } : {}) };
  const detail = body.length > 200 ? `${body.slice(0, 200)}…` : body;
  if (status === 401 || status === 403)
    return fail("E_AI_UNAUTHORIZED", "AI request not authorised.", base);
  if (status === 402) return fail("E_AI_QUOTA", "AI quota or credits exhausted.", base);
  if (status === 429) return fail("E_AI_RATE_LIMITED", "Too many AI requests.", base);
  return fail("E_AI_FAILED", `AI request failed (${status}).`, { ...base, detail });
}

function wire(messages: readonly AIMessage[]): Record<string, unknown>[] {
  return messages.map((m) => {
    if (m.role === "tool") return { role: "tool", tool_call_id: m.toolCallId, content: m.content };
    if (m.role === "assistant" && m.toolCalls?.length)
      return {
        role: "assistant",
        content: m.content === "" ? null : m.content,
        tool_calls: m.toolCalls.map((c) => ({
          id: c.id,
          type: "function",
          function: { name: c.name, arguments: JSON.stringify(c.args ?? {}) },
        })),
      };
    return { role: m.role, content: m.content };
  });
}

const FINISH: Readonly<Record<string, FinishReason>> = {
  stop: "stop",
  length: "length",
  tool_calls: "tool_calls",
  function_call: "tool_calls",
  content_filter: "content_filter",
};

/**
 * OpenRouter (OpenAI-compatible `/chat/completions`, `stream: true`) behind your proxy. Handles SSE keep-alive
 * comments, chunks split mid-UTF-8, multi-tool-call deltas accumulated by index, mid-stream `error` chunks and
 * `data: [DONE]`; HTTP 401/402/429/5xx map to typed codes (`retryAfterMs` when given); aborting ends the stream with
 * `finish: aborted`. Verified against a local SSE mock; **not yet against the live API**.
 * @example
 * ```tsx
 * import { openRouter } from "@muharrir/ai";
 *
 * const provider = openRouter({ endpoint: "/api/ai", models: { default: "openrouter/auto" } });
 * ```
 */
export function openRouter(options: OpenRouterOptions): AIProvider {
  if (isOpenRouter(options.endpoint) || Object.values(options.headers ?? {}).some(looksLikeKey))
    throw new MuharrirError(
      "E_INVALID_ARGUMENT",
      "Point `endpoint` at your own proxy: the OpenRouter key must never reach the client.",
      undefined,
    );
  const doFetch = options.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  return {
    async *stream(req: AIRequest, ctx): AsyncGenerator<AIStreamEvent> {
      const model = options.models[req.feature] ?? options.models.default;
      if (!model) {
        yield fail("E_INVALID_ARGUMENT", `No model configured for "${req.feature}".`);
        return;
      }
      const fallbacks = options.fallbackModels?.[req.feature];
      const body = {
        model,
        ...(fallbacks?.length ? { models: [model, ...fallbacks] } : {}),
        messages: wire(req.messages),
        stream: true,
        stream_options: { include_usage: true },
        ...(req.tools?.length
          ? {
              tools: req.tools.map((t) => ({
                type: "function",
                function: { name: t.name, description: t.description, parameters: t.inputSchema },
              })),
            }
          : {}),
        ...(req.temperature !== undefined ? { temperature: req.temperature } : {}),
        ...(req.maxTokens !== undefined ? { max_tokens: req.maxTokens } : {}),
        ...(req.responseFormat?.type === "json_schema"
          ? {
              response_format: {
                type: "json_schema",
                json_schema: { name: "result", strict: true, schema: req.responseFormat.schema },
              },
            }
          : {}),
      };
      let response: Response;
      try {
        const token = await options.getAuthToken?.();
        if (looksLikeKey(token)) {
          yield fail(
            "E_INVALID_ARGUMENT",
            "`getAuthToken` returned an OpenRouter key: it belongs behind the proxy, never in the client.",
          );
          return;
        }
        response = await doFetch(options.endpoint, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            accept: "text/event-stream",
            "x-muharrir-request-id": req.requestId,
            ...(token ? { authorization: `Bearer ${token}` } : {}),
            ...options.headers,
          },
          body: JSON.stringify(body),
          signal: ctx.signal,
        });
      } catch (error) {
        if (ctx.signal.aborted) yield { type: "finish", reason: "aborted" };
        else
          yield fail("E_AI_FAILED", "The AI service could not be reached.", {
            cause: String(error),
          });
        return;
      }
      if (!response.ok) {
        yield httpError(
          response.status,
          response.headers.get("retry-after"),
          await response.text().catch(() => ""),
        );
        return;
      }
      if (!response.body) {
        yield fail("E_AI_FAILED", "The AI service returned no stream.");
        return;
      }

      yield { type: "start", requestId: req.requestId, model };
      const parser = createSseParser();
      const calls = new Map<number, { id: string; name: string; args: string }>();
      let finish: FinishReason | null = null;
      let usage: Extract<AIStreamEvent, { type: "usage" }> | null = null;
      let done = false;

      function* handle(data: string): Generator<AIStreamEvent> {
        if (data.trim() === "[DONE]") {
          done = true;
          return;
        }
        let chunk: Chunk;
        try {
          chunk = JSON.parse(data) as Chunk; // as-ok: provider JSON, every field is read defensively
        } catch {
          yield fail("E_AI_BAD_OUTPUT", "The AI service sent a malformed chunk.");
          done = true;
          return;
        }
        if (chunk.error) {
          const code = Number(chunk.error.code);
          if (code === 402 || code === 429) {
            yield httpError(code, null, "");
            done = true;
            return;
          }
          yield fail("E_AI_FAILED", chunk.error.message ?? "The AI service reported an error.", {
            code: chunk.error.code ?? null,
          });
          done = true;
          return;
        }
        for (const choice of chunk.choices ?? []) {
          const delta = choice.delta;
          if (delta?.content) yield { type: "text", delta: delta.content };
          if (delta?.reasoning) yield { type: "reasoning", delta: delta.reasoning };
          for (const tc of delta?.tool_calls ?? []) {
            const index = tc.index ?? 0;
            const cur = calls.get(index) ?? { id: "", name: "", args: "" };
            if (tc.id) cur.id = tc.id;
            if (tc.function?.name) cur.name += tc.function.name;
            if (tc.function?.arguments) cur.args += tc.function.arguments;
            calls.set(index, cur);
          }
          if (choice.finish_reason) {
            if (choice.finish_reason === "error") {
              yield fail("E_AI_FAILED", "The model stopped with an error.");
              done = true;
              return;
            }
            finish = FINISH[choice.finish_reason] ?? "stop";
          }
        }
        if (chunk.usage)
          usage = {
            type: "usage",
            promptTokens: chunk.usage.prompt_tokens ?? 0,
            completionTokens: chunk.usage.completion_tokens ?? 0,
            ...(typeof chunk.usage.cost === "number" ? { costUsd: chunk.usage.cost } : {}),
          };
      }

      const reader = response.body.getReader();
      try {
        while (!done) {
          const { value, done: eof } = await reader.read();
          const events = eof ? parser.end() : parser.push(value);
          for (const e of events) {
            for (const out of handle(e.data)) {
              yield out;
              if (out.type === "error") return;
            }
            if (done) break;
          }
          if (eof) break;
        }
      } catch (error) {
        if (ctx.signal.aborted) yield { type: "finish", reason: "aborted" };
        else yield fail("E_AI_FAILED", "The AI stream was interrupted.", { cause: String(error) });
        return;
      } finally {
        reader.cancel().catch(() => undefined);
      }
      // The connection closed before the answer did: what came is a part, never the whole.
      if (!done && !finish) {
        yield fail("E_AI_FAILED", "The AI stream ended before the answer did.", { partial: true });
        return;
      }

      for (const [, call] of [...calls.entries()].sort((a, b) => a[0] - b[0])) {
        let args: unknown = {};
        if (call.args.trim() !== "") {
          try {
            args = JSON.parse(call.args);
          } catch {
            yield fail("E_AI_BAD_OUTPUT", `The model sent invalid arguments for "${call.name}".`, {
              tool: call.name,
            });
            return;
          }
        }
        yield { type: "tool_call", id: call.id || `call_${call.name}`, name: call.name, args };
      }
      if (usage) yield usage;
      yield { type: "finish", reason: finish ?? (calls.size > 0 ? "tool_calls" : "stop") };
    },
  };
}
