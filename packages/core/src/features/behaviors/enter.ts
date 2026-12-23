import {
  AllSelection,
  BlockRangeSelection,
  canSplit,
  chainCommands,
  NodeSelection,
  type ProseCommand,
  type ProseNode,
  TextSelection,
  type Transaction,
} from "../../kernel/index.ts";
import { isToggleOpen, setToggleOpen, toggleAround } from "../toggle/state.ts";
import {
  type BehaviorOptions,
  caretAt,
  continuingMarks,
  depthOf,
  EXIT_CONTAINERS,
  emptyParagraph,
  FLOW_CONTAINERS,
  inheritedAttrs,
  LIST_ITEMS,
  LISTS,
  TEXT_BLOCKS,
} from "./helpers.ts";

/** Insert `node` after position `after` and put the caret inside it. */
function insertAfterAndEnter(tr: Transaction, after: number, node: ProseNode): Transaction {
  tr.insert(after, node);
  return caretAt(tr, after + 1);
}

/** `Enter` inside a toggle summary (`docs/internals/behaviors.md §4.5`): open and enter the body, splitting the summary at the caret. */
const summaryEnter: ProseCommand = (state, dispatch) => {
  const { $from } = state.selection;
  if ($from.parent.type.name !== "toggleSummary") return false;
  const hit = toggleAround(state.doc, $from.pos);
  if (!hit) return false;
  if (!dispatch) return true;
  const summary = $from.parent;
  const tr = state.tr;
  const offset = $from.parentOffset;
  const body = hit.node.child(1);
  const bodyStart = hit.pos + 1 + hit.node.child(0).nodeSize; // before toggleContent
  const paragraph = state.schema.nodes["paragraph"];
  if (offset === 0 && summary.content.size > 0) {
    const p = emptyParagraph(state);
    if (!p) return false;
    dispatch(tr.insert(hit.pos, p).scrollIntoView());
    return true;
  }
  const trailing = summary.content.cut(offset);
  if (trailing.size > 0) tr.delete($from.pos, $from.start() + summary.content.size);
  setToggleOpen(state, tr, hit.pos, true);
  const contentStart = tr.mapping.map(bodyStart) + 1;
  if (trailing.size > 0 && paragraph) {
    tr.insert(contentStart, paragraph.create(null, trailing));
    caretAt(tr, contentStart + 1);
  } else if (body.childCount === 0 && paragraph) {
    tr.insert(contentStart, paragraph.create());
    caretAt(tr, contentStart + 1);
  } else {
    caretAt(tr, contentStart + 1);
  }
  dispatch(tr.scrollIntoView());
  return true;
};

/** `Enter` on the empty last paragraph of a toggle body leaves below the toggle. */
const bodyExit: ProseCommand = (state, dispatch) => {
  const { $from } = state.selection;
  const bodyDepth = $from.depth - 1;
  if (
    !state.selection.empty ||
    $from.parent.type.name !== "paragraph" ||
    $from.parent.content.size !== 0 ||
    bodyDepth < 1 ||
    $from.node(bodyDepth).type.name !== "toggleContent" ||
    $from.index(bodyDepth) !== $from.node(bodyDepth).childCount - 1
  )
    return false;
  if (!dispatch) return true;
  const p = emptyParagraph(state);
  if (!p) return false;
  const tr = state.tr;
  tr.delete($from.before(), $from.after());
  insertAfterAndEnter(tr, tr.mapping.map($from.after(bodyDepth - 1)), p);
  dispatch(tr.scrollIntoView());
  return true;
};

const toggleEnter: ProseCommand = chainCommands(summaryEnter, bodyExit);

/** `Enter` in code: auto-indent, and three Enters at the end leave the block (`docs/internals/behaviors.md §4.3`). */
function codeEnter(opts: BehaviorOptions): ProseCommand {
  return (state, dispatch) => {
    const sel = state.selection;
    const { $from } = sel;
    if ($from.parent.type.name !== "codeBlock") return false;
    if (!dispatch) return true;
    const tr = state.tr;
    if (!sel.empty) tr.deleteSelection();
    const $pos = tr.selection.$from;
    const text = $pos.parent.textContent;
    const before = text.slice(0, $pos.parentOffset);
    const atEnd = $pos.parentOffset === $pos.parent.content.size;
    if (opts.exitOnTripleEnter && atEnd && /\n\n$/.test(before)) {
      const p = emptyParagraph(state);
      if (!p) return false;
      const end = $pos.end();
      tr.delete(end - 2, end);
      const after = tr.mapping.map($pos.after());
      insertAfterAndEnter(tr, after, p);
      dispatch(tr.scrollIntoView());
      return true;
    }
    const line = before.slice(before.lastIndexOf("\n") + 1);
    const indent = /^[ \t]*/.exec(line)?.[0] ?? "";
    const extra = /[{([:]\s*$/.test(line) ? opts.codeIndent : "";
    tr.insertText(`\n${indent}${extra}`);
    dispatch(tr.scrollIntoView());
    return true;
  };
}

/** `Enter` at the end of a list item that has children → new first child (`docs/internals/behaviors.md §4.2`). */
function listEnterFirstChild(opts: BehaviorOptions): ProseCommand {
  return (state, dispatch) => {
    if (opts.listEnterWithChildren !== "firstChild") return false;
    const sel = state.selection;
    if (!sel.empty) return false;
    const { $from } = sel;
    const itemDepth = $from.depth - 1;
    if (itemDepth < 1 || !LIST_ITEMS.has($from.node(itemDepth).type.name)) return false;
    const item = $from.node(itemDepth);
    if ($from.parent !== item.firstChild || $from.parent.content.size === 0) return false;
    if ($from.parentOffset !== $from.parent.content.size) return false;
    const nested = item.childCount > 1 ? item.child(1) : null;
    if (!nested || !LISTS.has(nested.type.name)) return false;
    const itemType = nested.firstChild?.type;
    if (!itemType) return false;
    const newItem = itemType.createAndFill(
      itemType.name === "taskItem" ? { checked: false } : null,
    );
    if (!newItem) return false;
    if (dispatch) {
      const nestedStart = $from.after(); // after the first paragraph = start of the nested list node
      const tr = state.tr.insert(nestedStart + 1, newItem);
      caretAt(tr, nestedStart + 3);
      dispatch(tr.scrollIntoView());
    }
    return true;
  };
}

/** `Enter` on the empty last paragraph of a callout / quote leaves the container. */
const exitContainer: ProseCommand = (state, dispatch) => {
  const sel = state.selection;
  if (!sel.empty) return false;
  const { $from } = sel;
  const parent = $from.parent;
  const depth = $from.depth - 1;
  if (parent.type.name !== "paragraph" || parent.content.size !== 0 || depth < 1) return false;
  const container = $from.node(depth);
  if (!EXIT_CONTAINERS.has(container.type.name)) return false;
  if ($from.index(depth) !== container.childCount - 1) return false;
  if (!dispatch) return true;
  const tr = state.tr;
  const containerPos = $from.before(depth);
  if (container.childCount === 1) {
    // The only child is empty: the container simply becomes that paragraph.
    tr.replaceWith(containerPos, $from.after(depth), parent);
    caretAt(tr, containerPos + 1);
  } else {
    const p = emptyParagraph(state, inheritedAttrs(parent, parent.type, false));
    if (!p) return false;
    tr.delete($from.before(), $from.after());
    insertAfterAndEnter(tr, tr.mapping.map($from.after(depth)), p);
  }
  dispatch(tr.scrollIntoView());
  return true;
};

/** `Enter` in paragraphs and headings (`docs/internals/behaviors.md §4.1`, EC-INP-15). */
function textblockEnter(opts: BehaviorOptions): ProseCommand {
  return (state, dispatch) => {
    const { $from } = state.selection;
    const node = $from.parent;
    if (!TEXT_BLOCKS.has(node.type.name)) return false;
    // Lists own their Enter (split / lift / outdent), but not over a range that leaves the block (EC-LST-14).
    if (
      $from.sameParent(state.selection.$to) &&
      depthOf($from, (n) => LIST_ITEMS.has(n.type.name)) >= 0
    )
      return false;
    if (!dispatch) return true;
    const tr = state.tr;
    if (!state.selection.empty) tr.deleteSelection();
    const $pos = tr.selection.$from;
    const block = $pos.parent;
    const atStart = $pos.parentOffset === 0;
    const atEnd = $pos.parentOffset === block.content.size;
    const paragraph = state.schema.nodes["paragraph"];
    if (!paragraph) return false;
    const attrs = inheritedAttrs(block, paragraph, opts.inheritBlockColors);
    const item = LIST_ITEMS.has($pos.node(-1).type.name); // what the range left is split into two items
    if (atStart && block.content.size > 0 && !item) {
      // Empty paragraph ABOVE; the caret stays in the original block.
      tr.insert($pos.before(), paragraph.create(attrs));
      dispatch(tr.scrollIntoView());
      return true;
    }
    const keepHeading = block.type.name === "heading" && !atEnd && opts.headingSplit === "same";
    const nextType = keepHeading ? block.type : paragraph;
    const nextAttrs = keepHeading ? { ...block.attrs, id: null } : attrs;
    const marks = continuingMarks($pos, state);
    const types = [{ type: nextType, attrs: nextAttrs }];
    if (item) types.unshift({ type: $pos.node(-1).type, attrs: {} });
    // Single-block documents (the `inline` preset) cannot split: Enter is consumed, never an error.
    if (!canSplit(tr.doc, $pos.pos, types.length, types)) return true;
    tr.split($pos.pos, types.length, types);
    tr.setSelection(TextSelection.create(tr.doc, $pos.pos + 2 * types.length));
    if (marks.length > 0) tr.ensureMarks(marks);
    dispatch(tr.scrollIntoView());
    return true;
  };
}

/** `Mod-Enter` with blocks / an atom / everything selected: a new paragraph after the selection (never replaces it). */
const modEnterAfterSelection: ProseCommand = (state, dispatch) => {
  const sel = state.selection;
  if (
    !(
      sel instanceof BlockRangeSelection ||
      sel instanceof NodeSelection ||
      sel instanceof AllSelection
    )
  )
    return false;
  const p = emptyParagraph(state);
  if (!p) return false;
  if (dispatch) dispatch(insertAfterAndEnter(state.tr, sel.to, p).scrollIntoView());
  return true;
};

/** `Mod-Enter` in a toggle summary opens/closes it; in a task item it checks/unchecks. */
const modEnterToggleOrTask: ProseCommand = (state, dispatch) => {
  const { $from } = state.selection;
  if ($from.parent.type.name === "toggleSummary") {
    const hit = toggleAround(state.doc, $from.pos);
    if (!hit) return false;
    if (dispatch) {
      const tr = state.tr;
      setToggleOpen(state, tr, hit.pos, !isToggleOpen(state, hit.node));
      dispatch(tr);
    }
    return true;
  }
  const taskDepth = depthOf($from, (n) => n.type.name === "taskItem");
  if (taskDepth < 1) return false;
  if (dispatch) {
    const checked = $from.node(taskDepth).attrs["checked"] === true;
    dispatch(state.tr.setNodeAttribute($from.before(taskDepth), "checked", !checked));
  }
  return true;
};

/** `Mod-Enter` elsewhere: climb out of every flow container and add a paragraph after the outermost one. */
const modEnterExitBelow: ProseCommand = (state, dispatch) => {
  const { $from } = state.selection;
  if (!$from.parent.isTextblock) return false;
  let depth = $from.depth;
  while (depth > 1 && FLOW_CONTAINERS.has($from.node(depth - 1).type.name)) depth--;
  const p = emptyParagraph(state);
  if (!p) return false;
  if (dispatch) dispatch(insertAfterAndEnter(state.tr, $from.after(depth), p).scrollIntoView());
  return true;
};

/** `Mod-Enter`: toggle open/closed in a summary, check a task, otherwise a new paragraph below the container. */
export function modEnter(): ProseCommand {
  return chainCommands(modEnterAfterSelection, modEnterToggleOrTask, modEnterExitBelow);
}

/** The `Enter` resolution chain for Muharrir's behaviors (before the engine's defaults). */
export function enterCommand(opts: BehaviorOptions): ProseCommand {
  return chainCommands(
    toggleEnter,
    codeEnter(opts),
    listEnterFirstChild(opts),
    exitContainer,
    textblockEnter(opts),
  );
}
