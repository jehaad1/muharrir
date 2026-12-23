import { type JSONObject, MuharrirError } from "@muharrir/core";

/** A JSON Schema (draft-07 subset) as sent to the model. */
export type JSONSchema = JSONObject;

/** One message of a conversation. Tool results are data returned to the model, never instructions. */
export type AIMessage =
  | { readonly role: "system"; readonly content: string }
  | { readonly role: "user"; readonly content: string }
  | {
      readonly role: "assistant";
      readonly content: string;
      readonly toolCalls?: readonly {
        readonly id: string;
        readonly name: string;
        readonly args: unknown;
      }[];
    }
  | { readonly role: "tool"; readonly toolCallId: string; readonly content: string };

/** A tool the model may call (the executor validates every call). */
export interface AIToolSpec {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: JSONSchema;
}

/** Which product feature asks (the host maps it to a model; the library hard-codes no model ids). */
export type AIFeature = "ghost" | "menu" | "agent";

/** A request to a provider. */
export interface AIRequest {
  readonly requestId: string;
  readonly feature: AIFeature;
  readonly messages: readonly AIMessage[];
  readonly tools?: readonly AIToolSpec[];
  readonly temperature?: number;
  readonly maxTokens?: number;
  readonly responseFormat?:
    | { readonly type: "text" }
    | { readonly type: "json_schema"; readonly schema: JSONSchema };
}

/** Why a stream ended. */
export type FinishReason = "stop" | "length" | "tool_calls" | "content_filter" | "aborted";

/** The typed streaming protocol (no string sniffing): every provider yields exactly these events. */
export type AIStreamEvent =
  | { readonly type: "start"; readonly requestId: string; readonly model: string }
  | { readonly type: "text"; readonly delta: string }
  | { readonly type: "reasoning"; readonly delta: string }
  /** Emitted once, after the arguments are complete and parsed. */
  | {
      readonly type: "tool_call";
      readonly id: string;
      readonly name: string;
      readonly args: unknown;
    }
  | {
      readonly type: "usage";
      readonly promptTokens: number;
      readonly completionTokens: number;
      readonly costUsd?: number;
    }
  | { readonly type: "finish"; readonly reason: FinishReason }
  /** Terminal: nothing follows an error. */
  | { readonly type: "error"; readonly error: MuharrirError };

/** A model backend. `stream` never throws: failures arrive as an `error` event. */
export interface AIProvider {
  stream(req: AIRequest, ctx: { readonly signal: AbortSignal }): AsyncIterable<AIStreamEvent>;
}

/**
 * A stream that ends the moment `signal` aborts, whatever the provider does about it: "Stop" must work with a backend
 * that hangs or ignores the signal. A provider that throws (it should not) becomes an `error` event.
 */
export async function* untilAborted(
  stream: AsyncIterable<AIStreamEvent>,
  signal: AbortSignal,
): AsyncGenerator<AIStreamEvent> {
  const it = stream[Symbol.asyncIterator]();
  let stop: () => void = () => undefined;
  const aborted = new Promise<"aborted">((resolve) => {
    stop = () => resolve("aborted");
    signal.addEventListener("abort", stop, { once: true });
  });
  try {
    while (!signal.aborted) {
      const next = await Promise.race([it.next(), aborted]);
      if (next === "aborted" || signal.aborted) break;
      if (next.done) return;
      yield next.value;
      if (next.value.type === "error") return;
    }
    yield { type: "finish", reason: "aborted" };
  } catch (error) {
    if (signal.aborted) yield { type: "finish", reason: "aborted" };
    else
      yield {
        type: "error",
        error:
          error instanceof MuharrirError
            ? error
            : new MuharrirError("E_AI_FAILED", "The AI provider failed.", {}, { cause: error }),
      };
  } finally {
    signal.removeEventListener("abort", stop);
    // Not awaited: a provider that hangs would hang here too.
    void Promise.resolve(it.return?.()).catch(() => undefined);
  }
}

/** Collected result of a whole stream (convenience for non-streaming callers and tests). */
export interface AIResult {
  readonly text: string;
  readonly toolCalls: readonly {
    readonly id: string;
    readonly name: string;
    readonly args: unknown;
  }[];
  readonly usage: {
    readonly promptTokens: number;
    readonly completionTokens: number;
    readonly costUsd?: number;
  } | null;
  readonly finish: FinishReason | null;
  readonly error: MuharrirError | null;
}

/** Drain a stream into an {@link AIResult}. */
export async function collect(stream: AsyncIterable<AIStreamEvent>): Promise<AIResult> {
  let text = "";
  const toolCalls: { id: string; name: string; args: unknown }[] = [];
  let usage: AIResult["usage"] = null;
  let finish: FinishReason | null = null;
  let error: MuharrirError | null = null;
  for await (const event of stream) {
    if (event.type === "text") text += event.delta;
    else if (event.type === "tool_call")
      toolCalls.push({ id: event.id, name: event.name, args: event.args });
    else if (event.type === "usage")
      usage = {
        promptTokens: event.promptTokens,
        completionTokens: event.completionTokens,
        ...(event.costUsd !== undefined ? { costUsd: event.costUsd } : {}),
      };
    else if (event.type === "finish") finish = event.reason;
    else if (event.type === "error") error = event.error;
  }
  return { text, toolCalls, usage, finish, error };
}
