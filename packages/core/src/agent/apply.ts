import { blockOpsFor } from "../editor/blocks-api.ts";
import type { BlockId } from "../ids/generate.ts";
import type { JSONObject } from "../internal/json.ts";
import { isRecord } from "../internal/json.ts";
import type { ContentEngine } from "../io/content-engine.ts";
import type { EditorState, Transaction } from "../kernel/index.ts";
import { createSearchEngine } from "../search/engine.ts";
import { blockHash, HANDLERS, type OpContext } from "./handlers.ts";
import type { ApplyOptions, ApplyReport, Operation, OperationError } from "./types.ts";

export { blockHash };

/** What the executor needs (shared by editors and the headless entry point). */
export interface ApplyDeps {
  readonly engine: ContentEngine;
  newId(): string;
}

function isOperation(value: unknown): value is Operation {
  return isRecord(value) && typeof value["op"] === "string" && Object.hasOwn(HANDLERS, value["op"]);
}

/**
 * Apply operations to `state` as ONE transaction (one undo step). Validated, id-addressed, no DOM needed.
 * Returns the transaction to dispatch (or `null` when nothing applied / atomic rollback).
 */
export function applyOperationsToState(
  state: EditorState,
  operations: readonly Operation[],
  deps: ApplyDeps,
  options: ApplyOptions = {},
): { tr: Transaction | null; report: ApplyReport } {
  const atomic = options.atomic ?? true;
  const errors: OperationError[] = [];
  let applied = 0;
  let index = 0;
  let opName = "";
  const ctx: OpContext = {
    state,
    engine: deps.engine,
    ops: blockOpsFor({
      state: () => state,
      newId: deps.newId,
      cleanAttrs: deps.engine.sanitizeAttrs,
      normalizeChildren: (children) => {
        const content = deps.engine.normalize({ type: "doc", content: [...children] }).json[
          "content"
        ];
        return Array.isArray(content) ? (content as JSONObject[]) : [];
      },
    }),
    search: createSearchEngine(),
    created: [] as BlockId[],
    replaced: 0,
    fail(code, message) {
      errors.push({ index, op: opName, code, message });
      return false;
    },
  };
  let current = state.tr;
  const cloneTr = (source: Transaction): Transaction => {
    const copy = state.tr;
    for (const step of source.steps) copy.step(step);
    return copy;
  };

  for (const [i, operation] of operations.entries()) {
    if (atomic && errors.length > 0) break;
    index = i;
    opName = String((operation as { op?: unknown } | null)?.op);
    if (!isOperation(operation)) {
      ctx.fail("E_INVALID_ARGUMENT", `Unknown operation "${opName}".`);
      continue;
    }
    // Partial mode applies each operation on a copy so a failing operation cannot leave half-applied steps.
    const tr = atomic ? current : cloneTr(current);
    const handler = HANDLERS[operation.op] as (
      t: Transaction,
      op: Operation,
      c: OpContext,
    ) => boolean; // as-ok: keyed by operation.op
    if (handler(tr, operation, ctx)) {
      applied++;
      current = tr;
    }
  }

  const failedAtomically = atomic && errors.length > 0;
  const committed = !failedAtomically && current.steps.length > 0;
  return {
    tr: committed ? current : null,
    report: {
      applied: failedAtomically ? 0 : applied,
      errors,
      created: failedAtomically ? [] : ctx.created,
      replaced: failedAtomically ? 0 : ctx.replaced,
      committed,
    },
  };
}
