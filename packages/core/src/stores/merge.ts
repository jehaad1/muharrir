import { createIdGenerator } from "../ids/generate.ts";
import type { JSONObject, JSONValue } from "../internal/json.ts";
import { isRecord, stableStringify } from "../internal/json.ts";

/** What went wrong for one block when both sides changed it (EC-STO-23). */
export type MergeConflictKind =
  /** Both sides edited the same block differently. */
  | "edit-edit"
  /** I edited a block they deleted (mine is kept). */
  | "edit-delete"
  /** They edited a block I deleted (theirs is kept). */
  | "delete-edit"
  /** Both sides moved blocks within the same parent differently (their order wins). */
  | "move-move";

/** A block the merge could not combine; the block id, both versions and what was done about it. */
export interface MergeConflict {
  readonly id: string | null;
  readonly kind: MergeConflictKind;
  readonly mine: JSONObject | null;
  readonly theirs: JSONObject | null;
  /** `kept` = which version is in the result (`both`: mine, plus theirs as a copy with a fresh id). */
  readonly kept: "mine" | "theirs" | "both";
}

/** Result of {@link mergeDocuments}. */
export interface MergeResult {
  readonly json: JSONObject;
  readonly conflicts: readonly MergeConflict[];
  /** Blocks changed only by me / only by them / identically by both (not conflicts), for a "merged" summary. */
  readonly stats: { readonly mine: number; readonly theirs: number; readonly both: number };
}

/** Options of {@link mergeDocuments}. */
export interface MergeOptions {
  /**
   * What to keep when both sides edited a block: `both` (default) keeps mine and adds theirs right after it as a copy
   * with a new id, so nothing is lost; `mine` / `theirs` keep one version (the other is still listed in `conflicts`).
   */
  readonly onConflict?: "mine" | "theirs" | "both";
  /** Mints ids for the copies of `both` (default: the engine's generator). */
  readonly newId?: () => string;
}

type Node = JSONObject;
const same = (a: unknown, b: unknown): boolean => stableStringify(a) === stableStringify(b);
const attrsOf = (n: Node): JSONObject => (isRecord(n["attrs"]) ? (n["attrs"] as JSONObject) : {});
const idOf = (n: Node): string | null => {
  const id = attrsOf(n)["id"];
  return typeof id === "string" ? id : null;
};
const childrenOf = (n: Node | undefined): Node[] =>
  n && Array.isArray(n["content"]) ? (n["content"] as Node[]) : [];
/** A list the merge can align by id: non-empty, every child a block with an id. */
const isIdList = (list: readonly Node[]): boolean =>
  list.length > 0 && list.every((c) => c["type"] !== "text" && idOf(c) !== null);

interface Ctx {
  readonly onConflict: "mine" | "theirs" | "both";
  readonly newId: () => string;
  readonly conflicts: MergeConflict[];
  readonly stats: { mine: number; theirs: number; both: number };
}

/** Deep copy with fresh ids on every block (the "theirs" copy of a conflict, never a duplicate id). */
function withFreshIds(node: Node, ctx: Ctx): Node {
  const attrs = attrsOf(node);
  const copy: Node = { ...node };
  if (typeof attrs["id"] === "string") copy["attrs"] = { ...attrs, id: ctx.newId() };
  if (Array.isArray(node["content"]))
    copy["content"] = (node["content"] as Node[]).map((c) =>
      c["type"] === "text" ? c : withFreshIds(c, ctx),
    );
  return copy;
}

/** Three-way attribute merge: a key changed on one side takes that change; both sides differing → mine. */
function mergeAttrs(
  base: JSONObject,
  mine: JSONObject,
  theirs: JSONObject,
): { attrs: JSONObject; clash: boolean } {
  const out: JSONObject = {};
  let clash = false;
  for (const key of new Set([...Object.keys(mine), ...Object.keys(theirs)])) {
    const b = base[key];
    const m = mine[key];
    const t = theirs[key];
    let pick: JSONValue | undefined;
    if (same(m, t)) pick = m;
    else if (same(b, t)) pick = m;
    else if (same(b, m)) pick = t;
    else {
      pick = m;
      clash = true;
    }
    if (pick !== undefined) out[key] = pick;
  }
  return { attrs: out, clash };
}

/** What merging one block produced: the node, and whether the two sides clashed (so `both` can add a copy). */
interface Merged {
  readonly node: Node;
  readonly clash: boolean;
}

/** Merge one block that both sides still have and that differs between them. */
function mergeBlock(base: Node | undefined, mine: Node, theirs: Node, ctx: Ctx): Merged {
  if (same(mine, theirs)) {
    ctx.stats.both += 1;
    return { node: mine, clash: false };
  }
  if (base && same(base, theirs)) {
    ctx.stats.mine += 1;
    return { node: mine, clash: false };
  }
  if (base && same(base, mine)) {
    ctx.stats.theirs += 1;
    return { node: theirs, clash: false };
  }
  const baseAttrs = base ? attrsOf(base) : {};
  const { attrs, clash: attrsClash } = mergeAttrs(baseAttrs, attrsOf(mine), attrsOf(theirs));
  const mc = childrenOf(mine);
  const tc = childrenOf(theirs);
  const bc = childrenOf(base);
  let content: JSONValue | undefined = mine["content"];
  let contentClash = false;
  if (
    mine["type"] === theirs["type"] &&
    isIdList(mc) &&
    isIdList(tc) &&
    (bc.length === 0 || isIdList(bc))
  ) {
    content = mergeList(bc, mc, tc, ctx); // a container: merge its children block by block
  } else if (!same(mine["content"], theirs["content"])) {
    if (base && same(base["content"], theirs["content"])) content = mine["content"];
    else if (base && same(base["content"], mine["content"])) content = theirs["content"];
    else contentClash = true; // text edited on both sides: the unit of merging is the block
  }
  if (mine["type"] !== theirs["type"] || attrsClash || contentClash) {
    return conflict(ctx, "edit-edit", mine, theirs);
  }
  ctx.stats.both += 1;
  const merged: Node = { ...mine, ...(Object.keys(attrs).length > 0 ? { attrs } : {}) };
  if (content !== undefined) merged["content"] = content;
  return { node: merged, clash: false };
}

/** Record an edit-edit clash and pick the node by policy (`both` keeps mine; the caller adds the copy). */
function conflict(ctx: Ctx, kind: "edit-edit", mine: Node, theirs: Node): Merged {
  ctx.conflicts.push({
    id: idOf(mine) ?? idOf(theirs),
    kind,
    mine,
    theirs,
    kept: ctx.onConflict,
  });
  return { node: ctx.onConflict === "theirs" ? theirs : mine, clash: true };
}

/** Relative order of the ids two lists share (the rest is ignored). */
const restricted = (order: readonly string[], keep: ReadonlySet<string>): string[] =>
  order.filter((id) => keep.has(id));

/** Choose the order of surviving ids: the side that moved wins when only one did; theirs when both did. */
function mergeOrder(
  baseIds: readonly string[],
  mineIds: readonly string[],
  theirIds: readonly string[],
  survive: ReadonlySet<string>,
  ctx: Ctx,
): string[] {
  const common = (a: readonly string[], b: readonly string[]): Set<string> =>
    new Set(a.filter((id) => b.includes(id)));
  const sameOrder = (a: readonly string[], b: readonly string[]): boolean => {
    const keep = common(a, b);
    return restricted(a, keep).join("\n") === restricted(b, keep).join("\n");
  };
  const mineMoved = !sameOrder(baseIds, mineIds);
  const theirsMoved = !sameOrder(baseIds, theirIds);
  const primary = mineMoved && !theirsMoved ? mineIds : theirIds;
  const other = primary === mineIds ? theirIds : mineIds;
  if (mineMoved && theirsMoved && !sameOrder(mineIds, theirIds))
    ctx.conflicts.push({ id: null, kind: "move-move", mine: null, theirs: null, kept: "theirs" });
  const out = primary.filter((id) => survive.has(id));
  const placed = new Set(out);
  let previous: string | null = null;
  for (const id of other) {
    if (!survive.has(id)) continue;
    if (placed.has(id)) {
      previous = id;
      continue;
    }
    const at = previous === null ? 0 : out.indexOf(previous) + 1;
    out.splice(at, 0, id);
    placed.add(id);
    previous = id;
  }
  // Blocks neither list mentions cannot exist; anything left over (defensive) goes to the end in base order.
  for (const id of [...survive]) if (!placed.has(id)) out.push(id);
  return out;
}

/** Three-way merge of a list of id-addressed blocks. */
function mergeList(
  base: readonly Node[],
  mine: readonly Node[],
  theirs: readonly Node[],
  ctx: Ctx,
): Node[] {
  const ids = (list: readonly Node[]): string[] => list.map((n) => idOf(n) ?? ""); // isIdList guarantees ids
  const index = (list: readonly Node[]): Map<string, Node> =>
    new Map(list.map((n) => [idOf(n) ?? "", n]));
  const B = index(base);
  const M = index(mine);
  const T = index(theirs);
  const result = new Map<string, Node>();
  const copies = new Map<string, Node>();
  for (const id of new Set([...M.keys(), ...T.keys()])) {
    const b = B.get(id);
    const m = M.get(id);
    const t = T.get(id);
    if (m && t) {
      const merged = mergeBlock(b, m, t, ctx);
      result.set(id, merged.node);
      if (merged.clash && ctx.onConflict === "both") copies.set(id, withFreshIds(t, ctx));
    } else if (m) {
      if (!b) {
        ctx.stats.mine += 1; // a block I added
        result.set(id, m);
      } else if (same(b, m))
        ctx.stats.theirs += 1; // they deleted what I left alone
      else {
        // I edited what they deleted: keep my edit unless the host chose their side.
        ctx.conflicts.push({
          id,
          kind: "edit-delete",
          mine: m,
          theirs: null,
          kept: ctx.onConflict === "theirs" ? "theirs" : "mine",
        });
        if (ctx.onConflict !== "theirs") result.set(id, m);
      }
    } else if (t) {
      if (!b) {
        ctx.stats.theirs += 1; // a block they added
        result.set(id, t);
      } else if (same(b, t))
        ctx.stats.mine += 1; // I deleted what they left alone
      else {
        ctx.conflicts.push({
          id,
          kind: "delete-edit",
          mine: null,
          theirs: t,
          kept: ctx.onConflict === "mine" ? "mine" : "theirs",
        });
        if (ctx.onConflict !== "mine") result.set(id, t);
      }
    }
  }
  const order = mergeOrder(ids(base), ids(mine), ids(theirs), new Set(result.keys()), ctx);
  const out: Node[] = [];
  for (const id of order) {
    const node = result.get(id);
    if (node) out.push(node);
    const copy = copies.get(id);
    if (copy) out.push(copy);
  }
  return out;
}

/**
 * Block-level three-way merge of two edits of one document (EC-STO-23): `base` is the version both started from,
 * `mine` the local document with unsaved edits, `theirs` what arrived from the store. Blocks are matched by id (also
 * inside lists, quotes, toggles, columns), so edits to different blocks never conflict, an edit to a block's attributes
 * and an edit to its text on the other side combine, new blocks from both sides are kept in place, and a block that was
 * only deleted on one side is deleted. What cannot be combined (the same block edited differently, an edit against a
 * delete, both sides reordering) is reported in `conflicts` — nothing is overwritten silently, and with the default
 * `onConflict: "both"` neither version is lost.
 *
 * The input documents are never mutated. Blocks without ids (table rows and cells) are part of their parent and
 * merge as one unit. Run the result through `editor.setContent(json, { keepHistory: true })`.
 *
 * @example
 * const { json, conflicts } = mergeDocuments(lastSaved, editor.getJSON(), remote.json);
 * if (conflicts.length === 0) editor.setContent(json, { keepHistory: true });
 * @since 1.0.0
 */
export function mergeDocuments(
  base: JSONObject,
  mine: JSONObject,
  theirs: JSONObject,
  options: MergeOptions = {},
): MergeResult {
  const ctx: Ctx = {
    onConflict: options.onConflict ?? "both",
    newId: options.newId ?? createIdGenerator(),
    conflicts: [],
    stats: { mine: 0, theirs: 0, both: 0 },
  };
  const bc = childrenOf(base);
  const mc = childrenOf(mine);
  const tc = childrenOf(theirs);
  if (!(isIdList(mc) && isIdList(tc) && (bc.length === 0 || isIdList(bc)))) {
    // Blocks without ids cannot be aligned: the document is the unit (the two sides clash unless one is unchanged).
    const whole = mergeBlock(base, mine, theirs, ctx);
    return { json: whole.node, conflicts: ctx.conflicts, stats: ctx.stats };
  }
  const { attrs } = mergeAttrs(attrsOf(base), attrsOf(mine), attrsOf(theirs));
  const json: JSONObject = {
    ...mine,
    ...(Object.keys(attrs).length > 0 ? { attrs } : {}),
    content: mergeList(bc, mc, tc, ctx),
  };
  return { json, conflicts: ctx.conflicts, stats: ctx.stats };
}
