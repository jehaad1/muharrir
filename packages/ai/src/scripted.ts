import { MuharrirError } from "@muharrir/core";
import type { AIProvider, AIRequest, AIStreamEvent } from "./protocol.ts";

/** One scripted model turn (a recorded transcript step). */
export interface ScriptedTurn {
  readonly text?: string;
  readonly toolCalls?: readonly {
    readonly name: string;
    readonly args: unknown;
    readonly id?: string;
  }[];
  /** Fail this turn with a typed error instead (`E_AI_RATE_LIMITED`, …). */
  readonly error?: {
    readonly code: "E_AI_FAILED" | "E_AI_RATE_LIMITED" | "E_AI_QUOTA";
    readonly message: string;
  };
  /** Wait before answering (lets tests exercise abort / races). */
  readonly delayMs?: number;
}

/**
 * A deterministic provider that replays a recorded transcript: "eval-lite" (no live model in CI) and the playground
 * demo (no key needed). Text is streamed word by word so UI streaming paths are exercised. `requests` records what the
 * editor sent.
 * @example
 * ```tsx
 * import { AIAssistant, scriptedProvider } from "@muharrir/ai";
 *
 * // For tests: answers in this order, without a network.
 * const provider = scriptedProvider([{ text: "A shorter text." }]);
 * export const Demo = () => <AIAssistant provider={provider} />;
 * ```
 */
export function scriptedProvider(
  turns: readonly ScriptedTurn[],
): AIProvider & { readonly requests: AIRequest[] } {
  const requests: AIRequest[] = [];
  let turn = 0;
  return {
    requests,
    async *stream(req, ctx): AsyncGenerator<AIStreamEvent> {
      requests.push(req);
      const script = turns[turn++];
      yield { type: "start", requestId: req.requestId, model: "scripted" };
      if (!script) {
        yield { type: "text", delta: "(end of script)" };
        yield { type: "finish", reason: "stop" };
        return;
      }
      if (script.delayMs && !ctx.signal.aborted) {
        await new Promise<void>((resolve) => {
          const t = setTimeout(resolve, script.delayMs);
          ctx.signal.addEventListener("abort", () => {
            clearTimeout(t);
            resolve();
          });
        });
      }
      if (ctx.signal.aborted) {
        yield { type: "finish", reason: "aborted" };
        return;
      }
      if (script.error) {
        yield { type: "error", error: new MuharrirError(script.error.code, script.error.message) };
        return;
      }
      for (const word of (script.text ?? "").split(/(?<=\s)(?=\S)/)) {
        if (ctx.signal.aborted) {
          yield { type: "finish", reason: "aborted" };
          return;
        }
        yield { type: "text", delta: word };
      }
      let n = 0;
      for (const c of script.toolCalls ?? [])
        yield { type: "tool_call", id: c.id ?? `call_${turn}_${n++}`, name: c.name, args: c.args };
      yield { type: "usage", promptTokens: 10, completionTokens: 5 };
      yield { type: "finish", reason: script.toolCalls?.length ? "tool_calls" : "stop" };
    },
  };
}
