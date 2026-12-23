import {
  BlockRangeSelection,
  chainCommands,
  closeHistory,
  GapCursor,
  NodeSelection,
  type ProseCommand,
  type ProseNode,
  Selection,
  TextSelection,
} from "../../kernel/index.ts";
import {
  caretAt,
  depthOf,
  emptyParagraph,
  isSelectableBlock,
  LIST_ITEMS,
  selectNode,
} from "./helpers.ts";

/** Delete a block selection in ONE transaction; the caret lands on the nearest text position. */
export const deleteBlockSelection: ProseCommand = (state, dispatch) => {
  const sel = state.selection;
  if (!(sel instanceof BlockRangeSelection)) return false;
  if (!dispatch) return true;
  const tr = closeHistory(state.tr).deleteRange(sel.from, sel.to);
  if (tr.doc.childCount === 0) return false;
  const near = Selection.near(tr.doc.resolve(Math.min(sel.from, tr.doc.content.size)), -1);
  dispatch(tr.setSelection(near).scrollIntoView());
  return true;
};

/** Heading → paragraph on the first Backspace at its start (`docs/internals/behaviors.md §4.1`). */
const headingToParagraph: ProseCommand = (state, dispatch) => {
  const { $from, empty } = state.selection;
  if (!empty || $from.parentOffset !== 0 || $from.parent.type.name !== "heading") return false;
  const paragraph = state.schema.nodes["paragraph"];
  if (!paragraph) return false;
  if (dispatch) {
    const keep: Record<string, unknown> = {};
    for (const key of [
      "id",
      "dir",
      "textAlign",
      "indent",
      "lineHeight",
      "textColor",
      "backgroundColor",
    ]) {
      const v = $from.parent.attrs[key];
      if (v !== undefined && v !== null) keep[key] = v;
    }
    dispatch(state.tr.setNodeMarkup($from.before(), paragraph, keep).scrollIntoView());
  }
  return true;
};

/** Code block at start: empty → paragraph; non-empty → no-op (never merge code into prose by accident). */
const codeBackspace: ProseCommand = (state, dispatch) => {
  const { $from, empty } = state.selection;
  if (!empty || $from.parentOffset !== 0 || $from.parent.type.name !== "codeBlock") return false;
  if ($from.parent.content.size === 0) {
    const paragraph = state.schema.nodes["paragraph"];
    if (!paragraph) return false;
    if (dispatch)
      dispatch(state.tr.setNodeMarkup($from.before(), paragraph, null).scrollIntoView());
  }
  return true;
};

/** Backspace at the start of a toggle summary: unwrap the toggle without losing anything. */
const toggleBackspace: ProseCommand = (state, dispatch) => {
  const { $from, empty } = state.selection;
  if (!empty || $from.parentOffset !== 0 || $from.parent.type.name !== "toggleSummary")
    return false;
  const depth = $from.depth - 1;
  const toggle = $from.node(depth);
  if (toggle.type.name !== "toggle") return false;
  if (!dispatch) return true;
  const paragraph = state.schema.nodes["paragraph"];
  const summary = toggle.child(0);
  const body = toggle.child(1);
  const blocks: ProseNode[] = [];
  const bodyBlocks: ProseNode[] = [];
  body.forEach((child) => {
    bodyBlocks.push(child);
  });
  const bodyIsBlank =
    bodyBlocks.length === 0 || (bodyBlocks.length === 1 && bodyBlocks[0]?.content.size === 0);
  if (paragraph && (summary.content.size > 0 || bodyIsBlank))
    blocks.push(paragraph.create(null, summary.content));
  if (!bodyIsBlank) blocks.push(...bodyBlocks);
  const tr = state.tr.replaceWith($from.before(depth), $from.after(depth), blocks);
  caretAt(tr, $from.before(depth) + 1);
  dispatch(tr.scrollIntoView());
  return true;
};

/**
 * Backspace at the start of a text block whose previous sibling is an atom or an isolating container:
 * select it (second press deletes it). An EMPTY block is removed first (`docs/internals/behaviors.md §4.1`, EC-SEL-04).
 */
const selectPreviousBlock: ProseCommand = (state, dispatch) => {
  const { $from, empty } = state.selection;
  if (!empty || $from.parentOffset !== 0 || !$from.parent.isTextblock || $from.depth < 1)
    return false;
  if (depthOf($from, (n) => LIST_ITEMS.has(n.type.name)) >= 0) return false;
  const depth = $from.depth - 1;
  const index = $from.index(depth);
  if (index === 0) return false;
  const prev = $from.node(depth).child(index - 1);
  if (!isSelectableBlock(prev) || prev.isTextblock) return false;
  if (!dispatch) return true;
  const start = $from.before();
  const prevPos = start - prev.nodeSize;
  const tr = state.tr;
  if ($from.parent.content.size === 0) tr.delete(start, $from.after());
  selectNode(tr, prevPos);
  dispatch(tr.scrollIntoView());
  return true;
};

/** Delete at the end of a text block whose next sibling is an atom / isolating container: select it. */
const selectNextBlock: ProseCommand = (state, dispatch) => {
  const { $from, empty } = state.selection;
  if (
    !empty ||
    $from.parentOffset !== $from.parent.content.size ||
    !$from.parent.isTextblock ||
    $from.depth < 1
  )
    return false;
  if (depthOf($from, (n) => LIST_ITEMS.has(n.type.name)) >= 0) return false;
  const depth = $from.depth - 1;
  const index = $from.index(depth);
  const container = $from.node(depth);
  if (index >= container.childCount - 1) return false;
  const next = container.child(index + 1);
  if (!isSelectableBlock(next) || next.isTextblock) return false;
  if (!dispatch) return true;
  const after = $from.after();
  const tr = state.tr;
  if ($from.parent.content.size === 0) {
    tr.delete($from.before(), after);
    selectNode(tr, $from.before());
  } else {
    selectNode(tr, after);
  }
  dispatch(tr.scrollIntoView());
  return true;
};

/** A selected atom block that is the ONLY block of the document is replaced by an empty paragraph. */
const deleteLoneAtom: ProseCommand = (state, dispatch) => {
  const sel = state.selection;
  if (!(sel instanceof NodeSelection) || state.doc.childCount !== 1) return false;
  const p = emptyParagraph(state);
  if (!p) return false;
  if (dispatch) {
    const tr = state.tr.replaceWith(0, state.doc.content.size, p);
    dispatch(tr.setSelection(TextSelection.create(tr.doc, 1)).scrollIntoView());
  }
  return true;
};

/**
 * Backspace / Delete at a gap cursor (the caret between two atom blocks, or before/after an atom at the document
 * edge): select the neighboring block — first press selects, second deletes (EC-SEL-03). Without this the key falls
 * through to the list keymap, which assumes a textblock caret and throws on a depth-0 position.
 */
const gapCursorKey =
  (side: "before" | "after"): ProseCommand =>
  (state, dispatch) => {
    const sel = state.selection;
    if (!(sel instanceof GapCursor)) return false;
    const neighbour = side === "before" ? sel.$from.nodeBefore : sel.$from.nodeAfter;
    if (dispatch && neighbour && NodeSelection.isSelectable(neighbour)) {
      const pos = side === "before" ? sel.from - neighbour.nodeSize : sel.from;
      dispatch(state.tr.setSelection(NodeSelection.create(state.doc, pos)).scrollIntoView());
    }
    return true; // consumed either way: nothing else may interpret a gap caret as text
  };

/** Backspace resolution chain (before the engine's undo-input-rule / join / select defaults). */
export const backspaceCommand: ProseCommand = chainCommands(
  gapCursorKey("before"),
  deleteBlockSelection,
  deleteLoneAtom,
  toggleBackspace,
  codeBackspace,
  headingToParagraph,
  selectPreviousBlock,
);

/** Delete resolution chain. */
export const deleteCommand: ProseCommand = chainCommands(
  gapCursorKey("after"),
  deleteBlockSelection,
  deleteLoneAtom,
  selectNextBlock,
);
