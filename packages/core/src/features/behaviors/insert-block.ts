import {
  Fragment,
  NodeSelection,
  type ProseCommand,
  type ProseNode,
  Selection,
  Slice,
  TextSelection,
  type Transaction,
} from "../../kernel/index.ts";
import { currentBlock } from "./select.ts";

/**
 * The selection that stands for a point in the document: the block that starts there (between two blocks of the page, or
 * a block without text), everywhere else the caret in the nearest text.
 */
export function selectionAt(doc: ProseNode, pos: number): Selection {
  const node = doc.nodeAt(pos);
  const $pos = doc.resolve(pos);
  return node?.isBlock && (node.isAtom || $pos.depth === 0)
    ? NodeSelection.create(doc, pos)
    : TextSelection.near($pos);
}

/**
 * Where the block goes: the container (and index) that accepts it, nearest to the selection. `before`: in front of the
 * block at the selection instead of after it; a container it has to leave is left on that side only from its first child.
 */
function placement(
  state: Parameters<ProseCommand>[0],
  node: ProseNode,
  inFront = false,
): { pos: number; replace: number } | null {
  const block = currentBlock(state);
  let before = inFront;
  if (!block) return null;
  let pos = block.pos;
  let size = block.node.nodeSize;
  let blank =
    block.node.isTextblock && block.node.content.size === 0 && block.node.type.name === "paragraph";
  // Climb until the container accepts the new block (a list item cannot hold a callout's siblings, etc.).
  for (;;) {
    const $pos = state.doc.resolve(pos);
    const parent = $pos.parent;
    const index = $pos.index();
    if (before && !blank && parent.canReplaceWith(index, index, node.type))
      return { pos, replace: 0 };
    if (
      blank
        ? parent.canReplaceWith(index, index + 1, node.type)
        : parent.canReplaceWith(index + 1, index + 1, node.type)
    ) {
      return { pos: blank ? pos : pos + size, replace: blank ? size : 0 };
    }
    if ($pos.depth === 0) return null;
    before &&= index === 0;
    pos = $pos.before();
    size = parent.nodeSize;
    blank = false;
  }
}

/** Put the caret in the new block: inside its first text position, or after an atom (in a paragraph that follows). */
function enter(tr: Transaction, pos: number, node: ProseNode): void {
  if (node.isAtom) {
    const after = pos + node.nodeSize;
    const $after = tr.doc.resolve(after);
    const next = $after.nodeAfter;
    if (!next) {
      const paragraph = tr.doc.type.schema.nodes["paragraph"]?.createAndFill();
      if (paragraph && $after.parent.canReplaceWith($after.index(), $after.index(), paragraph.type))
        tr.insert(after, paragraph);
    }
    if (tr.doc.nodeAt(after)?.isTextblock)
      tr.setSelection(Selection.near(tr.doc.resolve(after + 1), 1));
    else tr.setSelection(NodeSelection.create(tr.doc, pos));
    return;
  }
  tr.setSelection(Selection.near(tr.doc.resolve(pos + 1), 1));
}

/**
 * `insertBlock(type, attrs?)`: replace the empty paragraph at the caret (or insert after the current block) with a
 * new block, filling required content. The basis of the slash menu and block insertion from the API.
 */
export function insertBlock(
  typeName: string,
  attrs?: Readonly<Record<string, unknown>>,
): ProseCommand {
  return (state, dispatch) => {
    const type = state.schema.nodes[typeName];
    if (!type?.isBlock) return false;
    const node = type.createAndFill(attrs ? { ...attrs } : null);
    if (!node) return false;
    const where = placement(state, node);
    if (!where) return false;
    if (dispatch) {
      const tr = state.tr;
      if (where.replace > 0) tr.replaceWith(where.pos, where.pos + where.replace, node);
      else tr.insert(where.pos, node);
      enter(tr, where.pos, node);
      dispatch(tr.scrollIntoView());
    }
    return true;
  };
}

/**
 * Insert several blocks (in order) where {@link insertBlock} would put the first, as ONE transaction — the batch
 * insertion of dropped/pasted files (EC-MED-01). The caret lands after the last block. `before`: in front of the block
 * at the selection (a file dropped on its upper half, EC-DND-07).
 */
export function insertBlocks(nodes: readonly ProseNode[], before = false): ProseCommand {
  return (state, dispatch) => {
    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    if (!first || !last) return false;
    const where = placement(state, first, before);
    if (!where) return false;
    if (dispatch) {
      const tr = state.tr;
      const fragment = Fragment.from(nodes);
      if (where.replace > 0)
        tr.replace(where.pos, where.pos + where.replace, new Slice(fragment, 0, 0));
      else tr.insert(where.pos, fragment);
      const lastPos = where.pos + fragment.size - last.nodeSize;
      enter(tr, lastPos, last);
      dispatch(tr.scrollIntoView());
    }
    return true;
  };
}
