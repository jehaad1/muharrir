import type { MuharrirEditor } from "@muharrir/core";
import { rectOf } from "./autoscroll.ts";

/** Where a drag would land. */
export interface DropTarget {
  /** Position for `blocks.move` (`before`/`after` a block id). */
  readonly position: { readonly before: string } | { readonly after: string };
  /** Indicator line in viewport coordinates. */
  readonly indicator: { readonly left: number; readonly right: number; readonly y: number };
  /** The schema accepts the dragged blocks there (and not inside themselves). */
  readonly valid: boolean;
  /** Dropping would not change anything (same place). */
  readonly noop: boolean;
  /** Id and type of the block the gap is next to. */
  readonly targetId: string;
  readonly targetType: string;
  /**
   * The schema does not take the dragged blocks there as they are, but they can go in wrapped: list items dropped
   * outside a list start a new list of the same kind; paragraphs dropped between list items become items.
   */
  readonly wrap?: DropWrap;
}

/** How dragged blocks are wrapped to fit where they land. */
export interface DropWrap {
  readonly kind: "list" | "item";
  /** The list type (`bulletList`, `orderedList`, `taskList`) or item type (`listItem`, `taskItem`) to wrap in. */
  readonly type: string;
}

/** The blocks being dragged: contiguous siblings, as a document range. */
export interface Dragged {
  readonly from: number;
  readonly to: number;
  readonly ids: readonly string[];
}

interface BlockLike {
  readonly attrs: Record<string, unknown>;
  readonly nodeSize: number;
  readonly type: { readonly name: string; readonly spec: { readonly group?: string } };
}
/** A movable block: its position and node. */
export interface Entry {
  readonly pos: number;
  readonly node: BlockLike;
}
interface Candidate {
  readonly pos: number;
  readonly id: string;
  readonly type: string;
  readonly rect: { left: number; right: number; top: number; bottom: number };
  readonly side: "before" | "after";
}
/** The engine view (structurally typed through the editor). */
export type View = MuharrirEditor["tiptap"]["view"];

// module-state-ok: immutable geometry constant (one indent step ≈ 24 px, docs/internals/behaviors.md §7.3)
const GAP_SLACK = 16;

/** Same rule as the behaviors: list items and nodes of the `block` group are movable blocks. */
function isBlockLevel(node: BlockLike): boolean {
  const name = node.type.name;
  return (
    name === "listItem" ||
    name === "taskItem" ||
    (node.type.spec.group ?? "").split(" ").includes("block")
  );
}

/** Movable blocks around a point, innermost first. */
export function chainAt(view: View, x: number, y: number, depth = 0): Entry[] {
  const doc = view.state.doc;
  const prose = rectOf(view.dom);
  const hit = view.posAtCoords({
    left: Math.min(Math.max(x, prose.left + 4), prose.right - 4),
    top: y,
  });
  // Over a bullet, a number or a checkbox the point is in the list's own padding, which belongs to the list, not to
  // the item beside it: look again from inside the item on that line, so the item (not the whole list) is the target.
  if (hit && hit.inside >= 0 && depth < 8) {
    const list = doc.nodeAt(hit.inside);
    if (list && LISTS.has(list.type.name)) {
      let found: { left: number; right: number } | null = null;
      list.forEach((_child, offset) => {
        if (found) return;
        const el = view.nodeDOM(hit.inside + 1 + offset) as HTMLElement | null;
        if (!el) return;
        const r = rectOf(el);
        if (y >= r.top && y < r.bottom) found = { left: r.left, right: r.right };
      });
      if (found) {
        const item = found as { left: number; right: number };
        const rtl =
          view.dom.ownerDocument.defaultView?.getComputedStyle(view.dom).direction === "rtl";
        const inner = rtl ? item.right - 2 : item.left + 2;
        if (Math.abs(inner - x) > 1) return chainAt(view, inner, y, depth + 1);
      }
    }
  }
  const chain: Entry[] = [];
  if (!hit) return chain;
  if (hit.inside >= 0) {
    const node = doc.nodeAt(hit.inside);
    if (node && isBlockLevel(node)) chain.push({ pos: hit.inside, node });
  }
  const $pos = doc.resolve(hit.pos);
  for (let d = $pos.depth; d > 0; d--) {
    const node = $pos.node(d);
    const pos = $pos.before(d);
    if (isBlockLevel(node) && !chain.some((c) => c.pos === pos)) chain.push({ pos, node });
  }
  return chain;
}

/** Candidate gaps sharing one visual position: the block, then each container it is the first/last child of. */
function candidatesFor(view: View, start: Entry, side: "before" | "after"): Candidate[] {
  const doc = view.state.doc;
  const out: Candidate[] = [];
  const push = (entry: Entry): void => {
    const el = view.nodeDOM(entry.pos) as HTMLElement | null;
    const id = entry.node.attrs["id"];
    if (!el || typeof id !== "string") return;
    const r = rectOf(el);
    out.push({
      pos: entry.pos,
      id,
      type: entry.node.type.name,
      rect: { left: r.left, right: r.right, top: r.top, bottom: r.bottom },
      side,
    });
  };
  push(start);
  let at = start.pos;
  for (;;) {
    const $at = doc.resolve(at);
    const edge = side === "before" ? $at.index() === 0 : $at.index() === $at.parent.childCount - 1;
    if (!edge || $at.depth === 0 || !isBlockLevel($at.parent)) break;
    at = $at.before();
    push({ pos: at, node: $at.parent });
  }
  return out;
}

/** Can `dragged` be inserted at `insertPos` (same container always can; others by content expression)? */
function accepts(view: View, dragged: Dragged, insertPos: number): boolean {
  const doc = view.state.doc;
  const $ins = doc.resolve(insertPos);
  const $src = doc.resolve(dragged.from);
  if ($ins.depth === $src.depth && $ins.start() === $src.start()) return true;
  const index = $ins.index();
  let ok = true;
  doc.slice(dragged.from, dragged.to).content.forEach((child) => {
    if (!$ins.parent.canReplaceWith(index, index, child.type)) ok = false;
  });
  return ok;
}

// module-state-ok: immutable schema vocabulary
const LISTS: ReadonlySet<string> = new Set(["bulletList", "orderedList", "taskList"]);
// module-state-ok: immutable schema vocabulary
const ITEMS: ReadonlySet<string> = new Set(["listItem", "taskItem"]);

/**
 * When `dragged` does not fit at `insertPos` as it is, can it fit wrapped (see {@link DropWrap})? Only whole, safe
 * cases: items start a new list of their kind, and only plain paragraphs become items.
 */
function wrapFor(view: View, dragged: Dragged, insertPos: number): DropWrap | null {
  const doc = view.state.doc;
  const $ins = doc.resolve(insertPos);
  const $src = doc.resolve(dragged.from);
  const names: string[] = [];
  doc.slice(dragged.from, dragged.to).content.forEach((child) => void names.push(child.type.name));
  if (names.length === 0) return null;
  const into = $ins.parent.type.name;
  if (names.every((n) => ITEMS.has(n)) && LISTS.has($src.parent.type.name)) {
    const list = view.state.schema.nodes[$src.parent.type.name];
    if (list && $ins.parent.canReplaceWith($ins.index(), $ins.index(), list))
      return { kind: "list", type: $src.parent.type.name };
  }
  if (names.every((n) => n === "paragraph") && LISTS.has(into))
    return { kind: "item", type: into === "taskList" ? "taskItem" : "listItem" };
  return null;
}

/** Whether the dragged blocks can land in a candidate gap, and how. */
function judge(
  view: View,
  dragged: Dragged,
  c: Candidate,
): { valid: boolean; noop: boolean; wrap: DropWrap | null } | null {
  const node = view.state.doc.nodeAt(c.pos);
  if (!node) return null;
  const insertPos = c.side === "before" ? c.pos : c.pos + node.nodeSize;
  const noop = insertPos >= dragged.from && insertPos <= dragged.to;
  const inside = c.pos >= dragged.from && c.pos < dragged.to;
  const fits = noop || accepts(view, dragged, insertPos);
  const wrap = !inside && !fits ? wrapFor(view, dragged, insertPos) : null;
  return { valid: !inside && (fits || wrap !== null), noop, wrap };
}

/**
 * "After the first line of an item that has sub-items" is, to a person, "the first sub-item": the gap is moved to
 * before the first item of that sub-list (same line on screen), so a dropped item joins the sub-list instead of
 * starting a second list beside it.
 */
function intoSubList(view: View, candidates: Candidate[]): Candidate[] {
  const first = candidates[0];
  if (first?.side !== "after") return candidates;
  const doc = view.state.doc;
  const $at = doc.resolve(first.pos);
  if (!ITEMS.has($at.parent.type.name) || $at.index() !== 0) return candidates;
  const node = doc.nodeAt(first.pos);
  if (!node) return candidates;
  const nextPos = first.pos + node.nodeSize;
  const next = doc.nodeAt(nextPos);
  if (!next || !LISTS.has(next.type.name) || next.childCount === 0) return candidates;
  const itemPos = nextPos + 1;
  const item = doc.nodeAt(itemPos);
  const el = view.nodeDOM(itemPos) as HTMLElement | null;
  const id = item?.attrs["id"];
  if (!item || !el || typeof id !== "string") return candidates;
  const r = rectOf(el);
  return [
    {
      pos: itemPos,
      id,
      type: item.type.name,
      rect: { left: r.left, right: r.right, top: r.top, bottom: r.bottom },
      side: "before",
    },
    ...candidates.slice(1),
  ];
}

/** Blocks whose first child is, on screen, the block itself (its first line is theirs). */
// module-state-ok: immutable schema vocabulary
const OWN_FIRST_LINE: ReadonlySet<string> = new Set([
  "listItem",
  "taskItem",
  "blockquote",
  "callout",
]);

/**
 * Two candidates on the same line, the first line of an item (or quote, or callout) and the item itself, are one gap to a
 * person: "above Bullet a" is above the item, never inside it before its words. The inner one is dropped whenever its
 * container is offered right after it.
 */
function sameLine(view: View, candidates: Candidate[]): Candidate[] {
  const doc = view.state.doc;
  const out = candidates.filter((c, i) => {
    const parent = candidates[i + 1];
    if (!parent) return true;
    const $c = doc.resolve(c.pos);
    if ($c.depth === 0 || $c.index() !== 0) return true;
    const container = $c.parent;
    return !(OWN_FIRST_LINE.has(container.type.name) && $c.before() === parent.pos);
  });
  return out.length > 0 ? out : candidates;
}

/** When a gap is right at the edge of a list of `listType`, the gap inside that list on the same line. */
function joinList(view: View, chosen: Candidate, listType: string): Candidate | null {
  const doc = view.state.doc;
  const node = doc.nodeAt(chosen.pos);
  if (!node) return null;
  const $at = doc.resolve(chosen.pos);
  const index = $at.index();
  const parent = $at.parent;
  // After a block that is followed by a list of this kind: the first item of that list. Before one: its last item.
  const neighbourIndex = chosen.side === "after" ? index + 1 : index - 1;
  const own = node.type.name === listType ? node : null;
  const neighbour =
    neighbourIndex >= 0 && neighbourIndex < parent.childCount ? parent.child(neighbourIndex) : null;
  let list = own;
  let listPos = chosen.pos;
  let side: "before" | "after" = chosen.side;
  if (!list && neighbour?.type.name === listType) {
    list = neighbour;
    listPos =
      chosen.side === "after" ? chosen.pos + node.nodeSize : chosen.pos - neighbour.nodeSize;
    side = chosen.side === "after" ? "before" : "after";
  }
  if (!list || list.childCount === 0) return null;
  const itemOffset = side === "after" ? list.content.size - (list.lastChild?.nodeSize ?? 0) : 0;
  const itemPos = listPos + 1 + itemOffset;
  const item = doc.nodeAt(itemPos);
  const el = view.nodeDOM(itemPos) as HTMLElement | null;
  const id = item?.attrs["id"];
  if (!item || !el || typeof id !== "string") return null;
  const r = rectOf(el);
  return {
    pos: itemPos,
    id,
    type: item.type.name,
    rect: { left: r.left, right: r.right, top: r.top, bottom: r.bottom },
    side,
  };
}

/** Whether the point is over a different editor's surface (two editors on one page keep their own blocks). */
function overOtherEditor(view: View, x: number, y: number): boolean {
  const root = view.dom.closest(".muharrir-root");
  const hit = view.root.elementFromPoint(x, y)?.closest(".muharrir-root") ?? null;
  return hit !== null && hit !== root;
}

/** The block above/below which a point outside the text lies (first/last top-level block). */
function outsideText(view: View, y: number): { entry: Entry; side: "before" | "after" } | null {
  const doc = view.state.doc;
  const first = doc.firstChild;
  const last = doc.lastChild;
  if (!first || !last) return null;
  const firstEl = view.nodeDOM(0) as HTMLElement | null;
  if (firstEl && y < rectOf(firstEl).top) return { entry: { pos: 0, node: first }, side: "before" };
  return { entry: { pos: doc.content.size - last.nodeSize, node: last }, side: "after" };
}

/**
 * Pick the gap nearest to the pointer and the depth (container level) that matches its horizontal position
 * (docs/internals/behaviors.md §7.3): above/below the block under the pointer, then shallower while the pointer is further out by
 * more than one indent step. Logical: in RTL the inline-start edge is the right edge.
 */
export function findDropTarget(
  editor: MuharrirEditor,
  x: number,
  y: number,
  dragged: Dragged,
  rtl: boolean,
): DropTarget | null {
  const view = editor.tiptap.view;
  const chain = chainAt(view, x, y);
  let start = chain[0];
  let side: "before" | "after" = "after";
  if (!start) {
    if (overOtherEditor(view, x, y)) return null; // blocks never travel into another editor (EC-DND-08)
    const outside = outsideText(view, y);
    if (!outside) return null;
    start = outside.entry;
    side = outside.side;
  } else {
    const el = view.nodeDOM(start.pos) as HTMLElement | null;
    if (!el) return null;
    const r = rectOf(el);
    side = y < (r.top + r.bottom) / 2 ? "before" : "after";
  }
  const candidates = sameLine(view, intoSubList(view, candidatesFor(view, start, side)));
  // The depth follows the pointer's horizontal position (further out = a shallower container); of the gaps at or
  // outside that depth, the innermost one the dragged blocks can actually go into is taken, so a gap that would be
  // refused (an item dropped before the first line of another item) gives way to the one a person means (before that
  // item) instead of showing a dead drop.
  const reach = candidates.findIndex((c) =>
    rtl ? x <= c.rect.right + GAP_SLACK : x >= c.rect.left - GAP_SLACK,
  );
  const from = reach === -1 ? candidates.length - 1 : reach;
  const judged = candidates.map((c) => judge(view, dragged, c));
  let pickAt = judged.findIndex((j, i) => i >= from && j !== null && j.valid);
  if (pickAt === -1) pickAt = from;
  const chosen = candidates[pickAt];
  const verdict = judged[pickAt];
  if (!chosen || !verdict) return null;
  const { noop, valid, wrap } = verdict;
  // An item that would start a new list right beside a list of its own kind joins that list instead: two identical
  // lists side by side look like one and number themselves twice.
  const joined = wrap?.kind === "list" ? joinList(view, chosen, wrap.type) : null;
  const joinedVerdict = joined ? judge(view, dragged, joined) : null;
  if (joined && joinedVerdict?.valid) {
    return {
      position: joined.side === "before" ? { before: joined.id } : { after: joined.id },
      indicator: {
        left: joined.rect.left,
        right: joined.rect.right,
        y: joined.side === "before" ? joined.rect.top : joined.rect.bottom,
      },
      valid: joinedVerdict.valid,
      noop: joinedVerdict.noop,
      targetId: joined.id,
      targetType: joined.type,
    };
  }
  return {
    position: chosen.side === "before" ? { before: chosen.id } : { after: chosen.id },
    indicator: {
      left: chosen.rect.left,
      right: chosen.rect.right,
      y: chosen.side === "before" ? chosen.rect.top : chosen.rect.bottom,
    },
    valid,
    noop,
    targetId: chosen.id,
    targetType: chosen.type,
    ...(wrap ? { wrap } : {}),
  };
}
