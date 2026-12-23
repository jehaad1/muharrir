import { ANNOUNCE_META, CLOSE_AFTER_META } from "../../events/types.ts";
import {
  AllSelection,
  BlockRangeSelection,
  closeHistory,
  collapseToText,
  Decoration,
  DecorationSet,
  type EditorState,
  NodeSelection,
  Plugin,
  PluginKey,
  type ProseCommand,
  type ProseNode,
  type ResolvedPos,
  Selection,
  Slice,
  TextSelection,
} from "../../kernel/index.ts";
import { LIST_ITEMS } from "./helpers.ts";

/** A block a selection refers to: its position (before the node) and the depth of the container holding it. */
export interface BlockRef {
  readonly pos: number;
  readonly node: ProseNode;
  readonly containerDepth: number;
}

/** Is `node` a block that may be selected, moved or duplicated on its own (not a structural part)? */
export function isBlockLevel(node: ProseNode): boolean {
  return (
    LIST_ITEMS.has(node.type.name) || (node.type.spec.group ?? "").split(" ").includes("block")
  );
}

/** The block the selection head belongs to (list items move/select as a whole). */
export function currentBlock(state: { selection: Selection; doc: ProseNode }): BlockRef | null {
  const sel = state.selection;
  if (sel instanceof BlockRangeSelection) {
    const first = sel.blocks[0];
    return first ? { pos: first.pos, node: first.node, containerDepth: sel.$from.depth } : null;
  }
  if (sel instanceof NodeSelection)
    return { pos: sel.from, node: sel.node, containerDepth: sel.$from.depth };
  const $head = sel.$head;
  let depth = $head.depth;
  if (depth >= 2 && LIST_ITEMS.has($head.node(depth - 1).type.name)) depth -= 1;
  // Parts of a structure (toggle summary / body, columns) are not blocks of their own: select/move the whole.
  while (depth > 0 && !isBlockLevel($head.node(depth))) depth--;
  if (depth === 0) return null;
  return { pos: $head.before(depth), node: $head.node(depth), containerDepth: depth - 1 };
}

/** Select exactly one block (as a block range). */
function selectBlocks(
  state: { doc: ProseNode },
  first: number,
  last = first,
  reverse = false,
): Selection {
  return BlockRangeSelection.ofBlocks(state.doc, first, last, reverse);
}

/** `Escape` ladder (docs/internals/behaviors.md §2.2): caret → block → parent container → … → doc-level clears. */
export const selectBlockUp: ProseCommand = (state, dispatch) => {
  const sel = state.selection;
  if (sel instanceof BlockRangeSelection || sel instanceof NodeSelection) {
    let depth = sel.$from.depth;
    // Structural parts (toggle body, column…) are skipped: the next level up is the whole structure.
    while (depth > 0 && !isBlockLevel(sel.$from.node(depth))) depth--;
    if (depth === 0) {
      // Doc level: clear — the caret returns to the start of the first selected block.
      if (dispatch) {
        const first =
          sel instanceof BlockRangeSelection ? (sel.blocks[0]?.pos ?? sel.from) : sel.from;
        dispatch(state.tr.setSelection(Selection.near(state.doc.resolve(first + 1), 1)));
      }
      return true;
    }
    if (dispatch) {
      const containerPos = sel.$from.before(depth);
      dispatch(state.tr.setSelection(selectBlocks(state, containerPos)).scrollIntoView());
    }
    return true;
  }
  const block = currentBlock(state);
  if (!block) return false;
  if (dispatch) dispatch(state.tr.setSelection(selectBlocks(state, block.pos)).scrollIntoView());
  return true;
};

/** Does the selection `[from, to]` lie strictly inside `[a, b]` (and differ from it)? */
const strictlyInside = (from: number, to: number, a: number, b: number): boolean =>
  a <= from && to <= b && (a < from || to < b);

/** The ladder of `Mod-a` and expand-selection above the word level: block text → each container → the document. */
export function stagedCandidates(state: EditorState): Selection[] {
  const $head = state.selection.$head;
  const candidates: Selection[] = [];
  if (
    $head.parent.isTextblock &&
    !(state.selection instanceof NodeSelection) &&
    !(state.selection instanceof BlockRangeSelection)
  ) {
    candidates.push(TextSelection.create(state.doc, $head.start(), $head.end()));
  }
  for (let d = $head.depth - 1; d >= 1; d--) {
    const container = $head.node(d);
    if (container.childCount < 2 && d === $head.depth - 1) continue;
    if (!container.firstChild || !isBlockLevel(container.firstChild)) continue;
    const start = $head.start(d);
    const end = $head.end(d);
    if (container.firstChild && container.lastChild) {
      candidates.push(
        BlockRangeSelection.ofBlocks(state.doc, start, end - container.lastChild.nodeSize),
      );
    }
  }
  candidates.push(new AllSelection(state.doc));
  return candidates;
}

/** Does the selection `[from, to]` lie strictly inside `[a, b]` (and differ from it)? */
export { strictlyInside };

/** Staged `Mod-a` (docs/internals/behaviors.md §2.1): block text → each enclosing container → the whole document. */
export const selectAllStaged: ProseCommand = (state, dispatch) => {
  const { from, to } = state.selection;
  const next = stagedCandidates(state).find((c) => strictlyInside(from, to, c.from, c.to));
  if (!next) return state.selection instanceof AllSelection;
  if (dispatch) dispatch(state.tr.setSelection(next).scrollIntoView());
  return true;
};

/** Indices of the selected blocks among their siblings. */
function siblingRange(sel: BlockRangeSelection): {
  lo: number;
  hi: number;
  parent: ProseNode;
  reversed: boolean;
} {
  const $from = sel.$from;
  const parent = $from.parent;
  const lo = $from.index();
  const hi = sel.$to.index() - 1;
  return { lo, hi: Math.max(lo, hi), parent, reversed: sel.head < sel.anchor };
}

const posOfIndex = ($pos: ResolvedPos, index: number): number => {
  let pos = $pos.start();
  for (let i = 0; i < index; i++) pos += $pos.parent.child(i).nodeSize;
  return pos;
};

/** Arrow keys on a block selection: move it to the adjacent block (`extend` grows/shrinks the range). */
export function moveBlockSelection(dir: -1 | 1, extend: boolean): ProseCommand {
  return (state, dispatch) => {
    const sel = state.selection;
    if (!(sel instanceof BlockRangeSelection)) return false;
    if (!dispatch) return true;
    const { lo, hi, parent, reversed } = siblingRange(sel);
    const $from = sel.$from;
    let nlo = lo;
    let nhi = hi;
    let nrev = reversed;
    if (!extend) {
      const target = dir === -1 ? lo - 1 : hi + 1;
      if (target < 0 || target >= parent.childCount) return true;
      nlo = nhi = target;
      nrev = false;
    } else if (dir === 1) {
      if (!reversed || lo === hi) {
        if (hi + 1 >= parent.childCount) return true;
        nhi = hi + 1;
        nrev = false;
      } else nlo = lo + 1;
    } else if (reversed || lo === hi) {
      if (lo === 0) return true;
      nlo = lo - 1;
      nrev = true;
    } else nhi = hi - 1;
    const first = posOfIndex($from, nlo);
    const last = posOfIndex($from, nhi);
    dispatch(state.tr.setSelection(selectBlocks(state, first, last, nrev)).scrollIntoView());
    return true;
  };
}

/** `Enter` on a block selection: edit — caret at the end of the first block. */
export const enterBlockSelection: ProseCommand = (state, dispatch) => {
  const sel = state.selection;
  if (!(sel instanceof BlockRangeSelection)) return false;
  if (dispatch) dispatch(state.tr.setSelection(collapseToText(state, sel, true)).scrollIntoView());
  return true;
};

/** After a structural edit: does the container at `pos` still satisfy its content expression? */
function parentStaysValid(tr: { doc: ProseNode }, pos: number): boolean {
  try {
    tr.doc.resolve(Math.min(pos, tr.doc.content.size)).parent.check();
    return true;
  } catch {
    return false;
  }
}

/** Move the current block / block selection up or down among its siblings (one transaction, ids preserved). */
export function moveBlock(dir: -1 | 1): ProseCommand {
  return (state, dispatch) => {
    const sel = state.selection;
    let from: number;
    let to: number;
    let $at: ResolvedPos;
    if (sel instanceof BlockRangeSelection) {
      from = sel.from;
      to = sel.to;
      $at = sel.$from;
    } else {
      const block = currentBlock(state);
      if (!block) return false;
      from = block.pos;
      to = block.pos + block.node.nodeSize;
      $at = state.doc.resolve(block.pos);
    }
    const parent = $at.parent;
    const index = $at.index();
    const lastIndex = sel instanceof BlockRangeSelection ? sel.$to.index() - 1 : index;
    const neighbour = dir === -1 ? index - 1 : lastIndex + 1;
    if (neighbour < 0 || neighbour >= parent.childCount) return true; // edge: consumed, no change
    if (!dispatch) return true;
    const moved = state.doc.slice(from, to).content;
    const other = parent.child(neighbour);
    const tr = closeHistory(state.tr).setMeta(CLOSE_AFTER_META, true).delete(from, to);
    const insertAt = dir === -1 ? from - other.nodeSize : from + other.nodeSize;
    tr.insert(insertAt, moved);
    if (!parentStaysValid(tr, insertAt)) return true; // the structure forbids this order: consumed, unchanged
    const shift = insertAt - from;
    if (sel instanceof BlockRangeSelection) {
      const a = sel.anchor + shift;
      const h = sel.head + shift;
      tr.setSelection(new BlockRangeSelection(tr.doc.resolve(a), tr.doc.resolve(h)));
    } else if (sel instanceof NodeSelection) {
      tr.setSelection(NodeSelection.create(tr.doc, sel.from + shift));
    } else {
      // A range that reaches outside the moved block (Shift-↑ then move) is clamped into it: the endpoints outside
      // were never part of the move, so shifting them would point into the wrong place (or past the document).
      const place = (p: number): number =>
        Math.min(tr.doc.content.size, Math.max(0, Math.min(Math.max(p, from), to) + shift));
      tr.setSelection(
        TextSelection.between(tr.doc.resolve(place(sel.anchor)), tr.doc.resolve(place(sel.head))),
      );
    }
    tr.setMeta(ANNOUNCE_META, {
      key: "block.moved",
      params: { position: (dir === -1 ? index - 1 : index + 1) + 1, count: parent.childCount },
    });
    dispatch(tr.scrollIntoView());
    return true;
  };
}

/** `Mod-d`: duplicate the selected blocks (the copies get fresh ids from the id plugin) and select the copies. */
export const duplicateBlocks: ProseCommand = (state, dispatch) => {
  const sel = state.selection;
  if (!(sel instanceof BlockRangeSelection) && !(sel instanceof NodeSelection)) {
    const block = currentBlock(state);
    if (!block) return false;
    if (dispatch) {
      const end = block.pos + block.node.nodeSize;
      const tr = closeHistory(state.tr).setMeta(CLOSE_AFTER_META, true).insert(end, block.node);
      if (!parentStaysValid(tr, end)) return true;
      dispatch(tr.setSelection(BlockRangeSelection.ofBlocks(tr.doc, end, end)).scrollIntoView());
    }
    return true;
  }
  const from = sel.from;
  const to = sel.to;
  if (dispatch) {
    const content = state.doc.slice(from, to).content;
    const tr = closeHistory(state.tr).setMeta(CLOSE_AFTER_META, true).insert(to, content);
    if (!parentStaysValid(tr, to)) return true;
    const lastPos = to + content.size - (content.lastChild?.nodeSize ?? 0);
    dispatch(tr.setSelection(BlockRangeSelection.ofBlocks(tr.doc, to, lastPos)).scrollIntoView());
  }
  return true;
};

/** Selected blocks get a class (the native selection is hidden for block ranges); text typed over them collapses first. */
export function blockSelectionPlugin(): Plugin {
  return new Plugin({
    key: new PluginKey("muharrirBlockSelection"),
    props: {
      decorations(state) {
        const sel = state.selection;
        if (!(sel instanceof BlockRangeSelection)) return null;
        return DecorationSet.create(
          state.doc,
          sel.blocks.map((b) =>
            Decoration.node(b.pos, b.pos + b.node.nodeSize, {
              class: "muharrir-block-selected",
              "data-block-selected": "",
            }),
          ),
        );
      },
      // EC-SEL-11: typing with blocks selected continues in the first block (never replaces them silently).
      handleTextInput(view, _from, _to, text) {
        const sel = view.state.selection;
        if (!(sel instanceof BlockRangeSelection)) return false;
        const target = collapseToText(view.state, sel, true);
        const tr = view.state.tr.setSelection(target);
        tr.insertText(text, target.from, target.to);
        view.dispatch(tr.scrollIntoView());
        return true;
      },
    },
  });
}

export { Slice };
