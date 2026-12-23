import type { Unsubscribe } from "../events/emitter.ts";
import { type BlockChange, CLOSE_AFTER_META } from "../events/types.ts";
import type { BlockId } from "../ids/generate.ts";
import type { JSONObject } from "../internal/json.ts";
import {
  BlockRangeSelection,
  closeHistory,
  type EditorState,
  type Transaction,
} from "../kernel/index.ts";
import type { sortReport as SortFn, SortReport } from "../sorting/sort.ts";
import { type BlockOps, createBlockOps, indexOf, isDescendant, refOf } from "./blocks-ops.ts";
import { SOURCE_META } from "./mode-guard.ts";
import type { BlockOpts, BlocksApi } from "./types.ts";

/** Dependencies of the blocks API (injected by `createEditor`). */
export interface BlocksDeps {
  state(): EditorState;
  dispatch(tr: Transaction): boolean;
  /** Normalize a doc JSON (sanitize + repair) and return its children. */
  normalizeChildren(children: readonly JSONObject[]): readonly JSONObject[];
  cleanAttrs(
    type: string,
    attrs: Readonly<Record<string, unknown>>,
  ): Record<string, unknown> | null;
  newId(): string;
  subscribe(cb: (changes: readonly BlockChange[]) => void): Unsubscribe;
  /** The sorting service (`services.sort`); without it `blocks.sort` does nothing. */
  sort?: typeof SortFn;
}

/** Create the shared transaction-level ops for an editor (also used by agent operations). */
export function blockOpsFor(
  deps: Pick<BlocksDeps, "state" | "newId" | "normalizeChildren" | "cleanAttrs">,
): BlockOps {
  return createBlockOps({
    get schema() {
      return deps.state().schema;
    },
    newId: deps.newId,
    normalizeChildren: deps.normalizeChildren,
    cleanAttrs: deps.cleanAttrs,
  });
}

/** Create the id-based, transaction-safe blocks API. Every mutating call is exactly one transaction. */
export function createBlocksApi(deps: BlocksDeps): BlocksApi {
  const ops = blockOpsFor(deps);
  const idx = () => indexOf(deps.state().doc);
  const toIds = (ids: BlockId | readonly BlockId[]): readonly BlockId[] =>
    typeof ids === "string" ? [ids] : ids;
  /** Run `fn` on a fresh transaction; dispatch (as exactly one undo step) only when it succeeds. */
  const run = <T>(fn: (tr: Transaction) => T | null | false, opts?: BlockOpts): T | null => {
    const tr = deps.state().tr;
    const result = fn(tr);
    if (result === null || result === false) return null;
    tr.setMeta(SOURCE_META, opts?.source ?? "api");
    closeHistory(tr).setMeta(CLOSE_AFTER_META, true);
    if (opts?.addToHistory === false) tr.setMeta("addToHistory", false);
    return deps.dispatch(tr) ? result : null;
  };

  return {
    get(id) {
      const e = idx().get(id);
      return e ? refOf(e) : null;
    },
    list(options = {}) {
      const types =
        options.type === undefined
          ? null
          : new Set(typeof options.type === "string" ? [options.type] : options.type);
      const index = idx();
      const out = [...index.values()].filter((e) => {
        if (types && !types.has(e.node.type.name)) return false;
        if (options.depth !== undefined && e.depth !== options.depth) return false;
        return !options.within || isDescendant(index, e, options.within);
      });
      return out.sort((a, b) => a.pos - b.pos).map(refOf);
    },
    insert: (input, at, opts) =>
      run((tr) => ops.insert(tr, Array.isArray(input) ? input : [input as never], at), opts) ?? [], // as-ok: narrowed by isArray
    update: (id, patch, opts) => run((tr) => ops.update(tr, id, patch), opts) !== null,
    turnInto: (ids, type, attrs) => run((tr) => ops.turnInto(tr, toIds(ids), type, attrs)) !== null,
    move: (ids, to, opts) => run((tr) => ops.move(tr, toIds(ids), to), opts) !== null,
    moveWrapped: (ids, to, wrap, opts) =>
      run((tr) => ops.moveWrapped(tr, toIds(ids), to, wrap), opts) !== null,
    duplicate: (ids, opts) => run((tr) => ops.duplicate(tr, toIds(ids)), opts) ?? [],
    remove: (ids, opts) => run((tr) => ops.remove(tr, toIds(ids)), opts) !== null,
    select(ids) {
      const list = toIds(ids);
      const entries = list.map((id) => idx().get(id));
      const first = entries[0];
      const last = entries[entries.length - 1];
      if (!first || !last || entries.some((e) => !e || e.parentId !== first.parentId)) return false;
      const sorted = [...(entries as NonNullable<(typeof entries)[number]>[])].sort(
        (a, b) => a.pos - b.pos,
      );
      for (let i = 1; i < sorted.length; i++) {
        const prev = sorted[i - 1];
        if (prev && sorted[i] && prev.pos + prev.node.nodeSize !== sorted[i]?.pos) return false;
      }
      const state = deps.state();
      const start = sorted[0]?.pos ?? first.pos;
      const lastEntry = sorted[sorted.length - 1] ?? last;
      return deps.dispatch(
        state.tr
          .setSelection(BlockRangeSelection.ofBlocks(state.doc, start, lastEntry.pos))
          .scrollIntoView(),
      );
    },
    sort: (parent, options) => {
      const sorter = deps.sort;
      return sorter ? run((tr) => sorter(tr, parent, options).changed, options) !== null : false;
    },
    sortReport(parent, options) {
      const sorter = deps.sort;
      if (!sorter) return null;
      let report: SortReport | null = null;
      const done = run((tr) => {
        report = sorter(tr, parent, options);
        return report.changed;
      }, options);
      return done === null && report === null ? null : report;
    },
    observe(filter, cb) {
      return deps.subscribe((changes) => {
        for (const c of changes) {
          if (filter.id && c.id !== filter.id) continue;
          if (filter.type && c.type !== filter.type) continue;
          cb(c);
        }
      });
    },
  };
}
