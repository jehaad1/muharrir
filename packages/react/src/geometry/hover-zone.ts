import { rectOf } from "./autoscroll.ts";
import { chainAt, type Entry, type View } from "./drop-target.ts";
import { pickHandleTarget } from "./handle-anchor.ts";

// module-state-ok: immutable constant
const LIST_NAMES: ReadonlySet<string> = new Set(["bulletList", "orderedList", "taskList"]);

/** The item of a list whose box holds a height, or null. */
function itemAt(
  view: View,
  list: Entry,
  y: number,
  covers: (entry: Entry, at: number, slack?: number) => boolean,
): Entry | null {
  const node = view.state.doc.nodeAt(list.pos);
  if (!node) return null;
  let found: Entry | null = null;
  node.forEach((child, offset) => {
    const item: Entry = { pos: list.pos + 1 + offset, node: child };
    if (!found && covers(item, y, 0)) found = item;
  });
  return found;
}

// module-state-ok: immutable constant
const ITEM_NAMES: ReadonlySet<string> = new Set(["listItem", "taskItem"]);

/** The innermost list item inside `item` (or `item` itself) whose box holds a height. */
function innermostItem(
  view: View,
  item: Entry,
  y: number,
  covers: (entry: Entry, at: number, slack?: number) => boolean,
): Entry {
  const node = view.state.doc.nodeAt(item.pos);
  if (!node) return item;
  let best = item;
  node.descendants((child, offset) => {
    if (!ITEM_NAMES.has(child.type.name)) return true;
    const inner: Entry = { pos: item.pos + 1 + offset, node: child };
    if (!covers(inner, y, 0)) return false; // nothing inside an item that does not hold the pointer does
    best = inner;
    return true;
  });
  return best;
}

/** A box in viewport coordinates. */
export interface ZoneBox {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

/** Room at the line start for the handle row ("+" and grip, 6 px off the text) and the pointer traveling to it. */
// module-state-ok: immutable geometry constant
export const HANDLE_GUTTER = 80;

/** Room past the line end: a pointer resting just beyond the column is still on that line. */
// module-state-ok: immutable geometry constant
export const LINE_END_SLACK = 72;

/** How far above and below a point the nearest line is looked for (the air between blocks, a heading's top margin). */
// module-state-ok: immutable geometry constant
export const GAP_REACH = 48;

/**
 * Whether a pointer is on the rows of the text: the column itself, the gutter at its start where the handle lives, and a
 * little past its end. Over any of it the handle stays with the line under the pointer; outside it the handle goes.
 * Logical: in RTL the gutter is on the right.
 *
 * @example inHandleZone(body.getBoundingClientRect(), e.clientX, e.clientY, false)
 * @since 1.0.0
 */
export function inHandleZone(
  body: ZoneBox,
  x: number,
  y: number,
  rtl: boolean,
  gutter: number = HANDLE_GUTTER,
  slack: number = LINE_END_SLACK,
): boolean {
  if (y < body.top || y > body.bottom) return false;
  const left = body.left - (rtl ? slack : gutter);
  const right = body.right + (rtl ? gutter : slack);
  return x >= left && x <= right;
}

/**
 * The nearest hit to `y`, looking at `y` first, then alternately just above and just below it, one `step` further each
 * time, up to `reach`. A pointer in the air between two blocks belongs to the nearer one, so the handle never blinks out
 * while crossing the gap, and it changes block at the middle of the gap. A tie goes to the block above (the line a
 * person just left).
 *
 * @example nearestHit((y) => blockAt(y), pointerY)
 * @since 1.0.0
 */
export function nearestHit<T>(
  probe: (y: number) => T | null | undefined,
  y: number,
  reach: number = GAP_REACH,
  step = 3,
): T | null {
  const here = probe(y);
  if (here) return here;
  for (let d = step; d <= reach; d += step) {
    const above = probe(y - d);
    if (above) return above;
    const below = probe(y + d);
    if (below) return below;
  }
  return null;
}

/**
 * The block whose row a pointer is on, for the block handle: `null` when the pointer is off the rows of the text (see
 * {@link inHandleZone}), otherwise the handle target of the line at that height, or of the nearest line when the pointer
 * is in the air between two blocks. The pointer's own x is clamped into the column, so the gutter and the space past a
 * short line count as that line.
 *
 * @example const entry = handleTargetAt(view, body, e.clientX, e.clientY, dir === "rtl")
 * @since 1.0.0
 */
export function handleTargetAt(
  view: View,
  body: Element,
  x: number,
  y: number,
  rtl: boolean,
): Entry | null {
  if (!inHandleZone(rectOf(body), x, y, rtl)) return null;
  const covers = (entry: Entry, at: number, slack?: number): boolean => {
    const el = view.nodeDOM(entry.pos);
    return !(el instanceof Element) || blockCovers(rectOf(el), at, slack);
  };
  return nearestHit((at) => {
    const picked = pickHandleTarget(chainAt(view, x, at));
    if (!picked) return null;
    // A whole list is never what a pointer on one of its lines means (its handle would sit on the first item): the
    // item on that line is.
    const listed = LIST_NAMES.has(picked.node.type.name)
      ? itemAt(view, picked, at, covers)
      : picked;
    // On the first pixels of a nested item the browser can answer with the end of its parent's line: the innermost
    // item whose box holds the pointer is the one meant.
    const entry =
      listed && ITEM_NAMES.has(listed.node.type.name)
        ? innermostItem(view, listed, at, covers)
        : listed;
    if (!entry) return null;
    // The hit must be on the block's own rows. In the air below a divider the browser answers with the start of the
    // next block, and on the first pixels of a line (a tall Arabic line) with the line above: the block whose box
    // holds the pointer is the one meant, so a neighbor that holds it wins and anything else is no hit.
    if (covers(entry, at)) return entry;
    const doc = view.state.doc;
    const $at = doc.resolve(entry.pos);
    const before = $at.nodeBefore;
    const after = doc.nodeAt(entry.pos + entry.node.nodeSize);
    const neighbors: Entry[] = [];
    if (after) neighbors.push({ pos: entry.pos + entry.node.nodeSize, node: after });
    if (before) neighbors.push({ pos: entry.pos - before.nodeSize, node: before });
    return neighbors.find((n) => covers(n, at, 0)) ?? null;
  }, y);
}

/**
 * Whether a block's box covers a height. A thin box (a divider, under 8 px) counts `slack` above and below it, so a
 * probe stepping `slack` at a time cannot step over a one-pixel line; a block of text counts exactly its box, so the
 * first pixels of a line never go to the line above.
 *
 * @example blockCovers(hr.getBoundingClientRect(), y) // true one step above or below the line
 * @since 1.0.0
 */
export function blockCovers(box: Pick<ZoneBox, "top" | "bottom">, y: number, slack = 3): boolean {
  const s = box.bottom - box.top < 8 ? slack : 0;
  return y >= box.top - s && y < box.bottom + s;
}
