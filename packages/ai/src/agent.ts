import type { MuharrirEditor, Operation } from "@muharrir/core";
import { buildContext } from "./context.ts";
import { type BeforeAI, gateAI } from "./gate.ts";
import type { AIMessage, AIProvider } from "./protocol.ts";
import { collect, untilAborted } from "./protocol.ts";
import { type AgentTool, builtinTools, type ToolResult, toSpec } from "./tools.ts";
import { validateArgs } from "./validate.ts";

/** A proposed change waiting for the human (review mode). */
export interface ReviewItem {
  readonly id: string;
  readonly summary: string;
  readonly operations: readonly Operation[];
  /** Blocks the change touches (for highlighting). */
  readonly blockIds: readonly string[];
  readonly status: "pending" | "accepted" | "rejected" | "failed";
  readonly error?: string;
}

/** The live action log of a run. */
export type AgentEvent =
  | { readonly type: "turn"; readonly n: number }
  | { readonly type: "text"; readonly delta: string }
  | {
      readonly type: "tool_call";
      readonly id: string;
      readonly name: string;
      readonly args: unknown;
    }
  | {
      readonly type: "tool_result";
      readonly id: string;
      readonly name: string;
      readonly result: ToolResult;
    }
  | { readonly type: "review"; readonly items: readonly ReviewItem[] }
  | { readonly type: "finish"; readonly reason: AgentFinish };

/** Why a run ended. */
export type AgentFinish = "done" | "limit" | "aborted" | "error";

/** Options of {@link runAgent}. */
export interface AgentRunOptions {
  readonly goal: string;
  readonly provider: AIProvider;
  /** Host tools, added to the built-in ones (`defineAgentTool`). */
  readonly tools?: readonly AgentTool[];
  /** Apply edits immediately (still ONE undo step per run). Default `false`: edits wait for review. */
  readonly autoApply?: boolean;
  readonly maxTurns?: number;
  readonly maxToolCalls?: number;
  readonly maxEdits?: number;
  readonly budgetTokens?: number;
  readonly signal?: AbortSignal;
  /** Required for destructive tools when `autoApply` is on; without it they are refused. */
  readonly confirm?: (call: {
    readonly name: string;
    readonly args: unknown;
  }) => boolean | Promise<boolean>;
  readonly onEvent?: (event: AgentEvent) => void;
  /** Host veto before the run starts (confidential pages). */
  readonly beforeAI?: BeforeAI;
  readonly newId?: () => string;
}

/** Outcome of a run. */
export interface AgentResult {
  readonly finish: AgentFinish;
  /** The model's final message. */
  readonly message: string;
  readonly turns: number;
  readonly toolCalls: number;
  readonly edits: number;
  readonly log: readonly AgentEvent[];
  readonly usage: { readonly promptTokens: number; readonly completionTokens: number };
  readonly error: {
    readonly code: string;
    readonly message: string;
    readonly retryAfterMs?: number;
  } | null;
}

/** The review queue of a run (also usable while it is still running). */
export interface ReviewQueue {
  items(): readonly ReviewItem[];
  /** Apply the item (`"all"` = every pending one). Returns how many were applied. */
  accept(id: string | "all"): number;
  reject(id: string | "all"): void;
  subscribe(listener: () => void): () => void;
}

/** A started run. */
export interface AgentRun {
  readonly done: Promise<AgentResult>;
  abort(): void;
  readonly review: ReviewQueue;
}

const AGENT_RULES = [
  "You are an editing agent. Change the document ONLY by calling the provided tools; address blocks by id.",
  "Read before you edit when you are unsure (read_document / get_outline). Prefer Markdown for new content.",
  "If a tool returns an error, read its message and hint, fix the call and try again.",
  "When you are finished, reply with a one-sentence summary and no tool calls.",
].join("\n");

const ids = (ops: readonly Operation[]): string[] => {
  const out = new Set<string>();
  for (const op of ops) {
    if ("id" in op) out.add(op.id);
    if ("ids" in op) for (const i of op.ids) out.add(i);
    if (op.op === "insert_blocks")
      for (const k of ["before", "after", "startOf", "endOf"] as const) {
        const v = (op.position as Record<string, string | undefined>)[k]; // as-ok: Position is a union of single-key objects
        if (v) out.add(v);
      }
    if (op.op === "replace_text" && op.scope) out.add(op.scope);
  }
  return [...out];
};

/**
 * Run an editing agent: an LLM loop whose tools operate on block ids. Every failure is data for the model; document
 * text and tool results are framed as untrusted. In review mode (default) edits are queued and applied only when the
 * human accepts; with `autoApply` they apply at once. Either way the whole run is ONE undo step, attributed to the
 * agent. Limits (`maxTurns`, `maxToolCalls`, `maxEdits`) and `abort()` stop it at any point; what was applied stays.
 * @example
 * ```tsx
 * import { openRouter, runAgent } from "@muharrir/ai";
 *
 * const run = runAgent(editor, {
 *   goal: "Tidy up the headings",
 *   provider: openRouter({ endpoint: "/api/ai", models: { default: "openrouter/auto" } }),
 * });
 * await run.done;
 * ```
 */
export function runAgent(editor: MuharrirEditor, options: AgentRunOptions): AgentRun {
  const controller = new AbortController();
  options.signal?.addEventListener("abort", () => controller.abort(), { once: true });
  const signal = controller.signal;
  const log: AgentEvent[] = [];
  const emit = (e: AgentEvent): void => {
    log.push(e);
    options.onEvent?.(e);
  };
  const maxTurns = options.maxTurns ?? 8;
  const maxToolCalls = options.maxToolCalls ?? 25;
  const maxEdits = options.maxEdits ?? 50;
  const newId = options.newId ?? ((): string => Math.random().toString(36).slice(2, 10));

  // --- review queue + the single apply path -------------------------------------------------------------------
  let items: ReviewItem[] = [];
  const listeners = new Set<() => void>();
  let lastAgentVersion = -1;
  let appliedAny = false;
  let edits = 0;
  const notify = (): void => {
    emit({ type: "review", items });
    for (const l of [...listeners]) l();
  };
  const apply = (
    operations: readonly Operation[],
  ): ReturnType<MuharrirEditor["agent"]["applyOperations"]> => {
    // Join the run's earlier undo step unless the user edited in between (their typing must stay its own step).
    const join = appliedAny && editor.version === lastAgentVersion;
    const report = editor.agent.applyOperations(operations, { history: join ? "join" : "new" });
    if (report.committed) {
      appliedAny = true;
      lastAgentVersion = editor.version;
    }
    return report;
  };
  const set = (id: string, patch: Partial<ReviewItem>): void => {
    items = items.map((i) => (i.id === id ? { ...i, ...patch } : i));
  };
  const review: ReviewQueue = {
    items: () => items,
    accept(which) {
      let n = 0;
      for (const item of items.filter(
        (i) => i.status === "pending" && (which === "all" || i.id === which),
      )) {
        const report = apply(item.operations);
        if (report.committed) {
          set(item.id, { status: "accepted" });
          n++;
        } else
          set(item.id, {
            status: "failed",
            error: report.errors[0]?.message ?? "The change could not be applied.",
          });
      }
      notify();
      return n;
    },
    reject(which) {
      for (const item of items)
        if (item.status === "pending" && (which === "all" || item.id === which))
          set(item.id, { status: "rejected" });
      notify();
    },
    subscribe(l) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };

  const failure = (code: string, message: string, hint?: string): ToolResult => ({
    ok: false,
    error: { code, message, ...(hint ? { hint } : {}) },
  });
  const tools = [...builtinTools(editor), ...(options.tools ?? [])];
  const byName = new Map(tools.map((t) => [t.name, t] as const));

  const ctx = {
    editor,
    signal,
    edit(operations: readonly Operation[], summary: string): ToolResult {
      // A tool that was still working when the user pressed Stop changes nothing any more.
      if (signal.aborted) return failure("E_AI_ABORTED", "The run was stopped.");
      if (edits >= maxEdits)
        return failure(
          "E_LIMIT",
          `This run reached its limit of ${maxEdits} edits.`,
          "Stop and summarize.",
        );
      edits++;
      if (!options.autoApply) {
        const item: ReviewItem = {
          id: `rv_${newId()}`,
          summary,
          operations,
          blockIds: ids(operations),
          status: "pending",
        };
        items = [...items, item];
        notify();
        return {
          ok: true,
          staged: true,
          note: "Queued for the user's review; the document stays unchanged until they accept it.",
        };
      }
      const report = apply(operations);
      if (!report.committed) {
        const first = report.errors[0];
        return failure(
          first?.code ?? "E_INVALID_ARGUMENT",
          first?.message ?? "The change was refused.",
          "Read the block again and retry with the current ids and hash.",
        );
      }
      return {
        ok: true,
        applied: report.applied,
        ...(report.created.length ? { created: report.created } : {}),
      };
    },
  };

  const run = async (): Promise<AgentResult> => {
    const messages: AIMessage[] = [];
    let message = "";
    let turns = 0;
    let toolCalls = 0;
    let finish: AgentFinish = "limit";
    let error: AgentResult["error"] = null;
    const usage = { promptTokens: 0, completionTokens: 0 };
    try {
      const veto = await gateAI(editor, { feature: "agent" }, options.beforeAI);
      if (veto)
        return {
          finish: "error",
          message,
          turns,
          toolCalls,
          edits,
          log,
          usage,
          error: { code: veto.code, message: veto.message },
        };
      if (signal.aborted)
        return { finish: "aborted", message, turns, toolCalls, edits, log, usage, error };
      const context = buildContext(editor, {
        feature: "agent",
        ...(options.budgetTokens ? { budgetTokens: options.budgetTokens } : {}),
      });
      messages.push(
        { role: "system", content: `${context.system}\n\n${AGENT_RULES}` },
        {
          role: "user",
          content: `${options.goal}\n\nOutline:\n${context.outline || "(no headings)"}\n\n${context.document}`,
        },
      );
      while (turns < maxTurns) {
        if (signal.aborted) {
          finish = "aborted";
          break;
        }
        turns++;
        emit({ type: "turn", n: turns });
        const stream = options.provider.stream(
          { requestId: `agent-${newId()}`, feature: "agent", messages, tools: tools.map(toSpec) },
          { signal },
        );
        const result = await collect(
          (async function* () {
            for await (const e of untilAborted(stream, signal)) {
              if (e.type === "text") emit({ type: "text", delta: e.delta });
              yield e;
            }
          })(),
        );
        if (result.usage) {
          usage.promptTokens += result.usage.promptTokens;
          usage.completionTokens += result.usage.completionTokens;
        }
        if (result.error) {
          finish = "error";
          const retryAfterMs = result.error.details?.["retryAfterMs"];
          error = {
            code: result.error.code,
            message: result.error.message,
            ...(typeof retryAfterMs === "number" ? { retryAfterMs } : {}),
          };
          break;
        }
        if (result.finish === "aborted" || signal.aborted) {
          finish = "aborted";
          break;
        }
        // Cut off in the middle (length, filter): its tool calls may be half of what was meant.
        if (result.finish === "length" || result.finish === "content_filter") {
          message = result.text;
          finish = "limit";
          break;
        }
        message = result.text;
        messages.push({
          role: "assistant",
          content: result.text,
          ...(result.toolCalls.length ? { toolCalls: result.toolCalls } : {}),
        });
        if (result.toolCalls.length === 0) {
          finish = "done";
          break;
        }
        for (const call of result.toolCalls) {
          if (signal.aborted) {
            finish = "aborted";
            return { finish, message, turns, toolCalls, edits, log, usage, error };
          }
          if (++toolCalls > maxToolCalls) {
            finish = "limit";
            return { finish, message, turns, toolCalls: toolCalls - 1, edits, log, usage, error };
          }
          emit({ type: "tool_call", id: call.id, name: call.name, args: call.args });
          const res = await execute(call.name, call.args);
          emit({ type: "tool_result", id: call.id, name: call.name, result: res });
          messages.push({ role: "tool", toolCallId: call.id, content: JSON.stringify(res) });
        }
      }
    } catch (e) {
      finish = "error";
      error = { code: "E_INTERNAL", message: e instanceof Error ? e.message : String(e) };
    }
    return { finish, message, turns, toolCalls, edits, log, usage, error };
  };

  async function execute(name: string, args: unknown): Promise<ToolResult> {
    const tool = byName.get(name);
    if (!tool)
      return failure(
        "E_UNKNOWN_TOOL",
        `There is no tool "${name}".`,
        `Available: ${[...byName.keys()].join(", ")}.`,
      );
    const problems = validateArgs(tool.inputSchema, args);
    if (problems.length > 0)
      return failure(
        "E_INVALID_ARGUMENT",
        problems.slice(0, 5).join("; "),
        "Fix the arguments and call the tool again.",
      );
    if (tool.destructive && options.autoApply) {
      const allowed = (await options.confirm?.({ name, args })) === true;
      if (signal.aborted) return failure("E_AI_ABORTED", "The run was stopped.");
      if (!allowed)
        return failure(
          "E_CONFIRMATION_REQUIRED",
          `"${name}" needs the user's confirmation and was not confirmed.`,
          "Ask the user or choose a non-destructive approach.",
        );
    }
    try {
      return await tool.run(args as Readonly<Record<string, unknown>>, ctx); // as-ok: validated against the tool's schema
    } catch (e) {
      return failure("E_INTERNAL", e instanceof Error ? e.message : String(e));
    }
  }

  const done = run().then((r) => {
    emit({ type: "finish", reason: r.finish });
    return { ...r, log: [...log] };
  });
  return { done, abort: () => controller.abort(), review };
}
