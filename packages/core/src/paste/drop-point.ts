import { selectionAt } from "../features/behaviors/insert-block.ts";
import { currentBlock } from "../features/behaviors/select.ts";
import type { EditorView } from "../kernel/index.ts";

/** Something was dropped on the editor. */
export interface Drop {
  readonly view: EditorView;
  /** The position under the pointer (`posAtCoords`). */
  readonly at: { readonly pos: number; readonly inside: number };
  /** The pointer, in client pixels. */
  readonly y: number;
}

/** Where dropped files go: a document position, and whether they go in front of the block there. */
export interface DropPoint {
  readonly pos: number;
  readonly before: boolean;
}

/** The place of a drop at the pointer: the upper half of a block means in front of it (EC-DND-07). */
export function dropPoint({ view, at, y }: Drop): DropPoint {
  const { doc } = view.state;
  const $pos = doc.resolve(at.pos);
  // Between two blocks of the page: exactly there.
  if ($pos.depth === 0 && at.inside < 0)
    return $pos.nodeAfter
      ? { pos: at.pos, before: true }
      : { pos: at.pos - ($pos.nodeBefore?.nodeSize ?? 0), before: false };
  const node = at.inside >= 0 ? doc.nodeAt(at.inside) : null;
  const pos = node?.isBlock && node.isAtom ? at.inside : at.pos;
  const block = currentBlock({ doc, selection: selectionAt(doc, pos) });
  const el = block && view.nodeDOM(block.pos);
  const box = el instanceof HTMLElement ? el.getBoundingClientRect() : null; // geometry-ok: which half of the block the pointer is on
  return { pos, before: box !== null && y < box.top + box.height / 2 };
}
