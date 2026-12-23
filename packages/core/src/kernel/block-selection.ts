import {
  type EditorState,
  type Mappable,
  type ProseNode,
  type ResolvedPos,
  Selection,
  TextSelection,
} from "./pm.ts";

class BlockRangeBookmark {
  readonly anchor: number;
  readonly head: number;
  constructor(anchor: number, head: number) {
    this.anchor = anchor;
    this.head = head;
  }
  map(mapping: Mappable): BlockRangeBookmark {
    return new BlockRangeBookmark(mapping.map(this.anchor), mapping.map(this.head));
  }
  resolve(doc: ProseNode): Selection {
    const $a = doc.resolve(this.anchor);
    const $h = doc.resolve(this.head);
    return $a.parent === $h.parent && !$a.parent.inlineContent && this.anchor !== this.head
      ? new BlockRangeSelection($a, $h)
      : Selection.near($h);
  }
}

/** One selected block: its start position (before the node) and the node. */
export interface SelectedBlock {
  readonly pos: number;
  readonly node: ProseNode;
}

/**
 * A selection of whole sibling blocks (Notion-style multi-block selection, `docs/internals/behaviors.md §2`).
 * `$anchor`/`$head` sit BETWEEN blocks of one container; `anchor <= head` unless the user extended upward.
 */
export class BlockRangeSelection extends Selection {
  constructor($anchor: ResolvedPos, $head: ResolvedPos) {
    super($anchor, $head);
  }

  /** The blocks in the range, in document order. */
  get blocks(): readonly SelectedBlock[] {
    const out: SelectedBlock[] = [];
    const parent = this.$from.parent;
    let pos = this.$from.start();
    parent.forEach((node, offset) => {
      const start = this.$from.start() + offset;
      if (start >= this.from && start + node.nodeSize <= this.to) out.push({ pos: start, node });
      pos = start;
    });
    void pos;
    return out;
  }

  /** Depth of the container whose children are selected. */
  get containerDepth(): number {
    return this.$from.depth;
  }

  override map(doc: ProseNode, mapping: Mappable): Selection {
    const anchor = mapping.map(this.anchor, this.anchor <= this.head ? 1 : -1);
    const head = mapping.map(this.head, this.anchor <= this.head ? -1 : 1);
    if (anchor === head) return Selection.near(doc.resolve(head));
    const $a = doc.resolve(anchor);
    const $h = doc.resolve(head);
    if ($a.parent === $h.parent && !$a.parent.inlineContent) return new BlockRangeSelection($a, $h);
    return TextSelection.between($a, $h);
  }

  override eq(other: Selection): boolean {
    return (
      other instanceof BlockRangeSelection &&
      other.anchor === this.anchor &&
      other.head === this.head
    );
  }

  override toJSON(): { type: string; anchor: number; head: number } {
    return { type: "muharrirBlockRange", anchor: this.anchor, head: this.head };
  }

  override getBookmark(): BlockRangeBookmark {
    return new BlockRangeBookmark(this.anchor, this.head);
  }

  static override fromJSON(
    doc: ProseNode,
    json: { anchor: number; head: number },
  ): BlockRangeSelection {
    return new BlockRangeSelection(doc.resolve(json.anchor), doc.resolve(json.head));
  }

  /** Select the blocks `[first … last]` (positions are block starts in the same container). `reverse` puts the head first. */
  static ofBlocks(
    doc: ProseNode,
    first: number,
    last: number,
    reverse = false,
  ): BlockRangeSelection {
    const lastNode = doc.nodeAt(last);
    if (!lastNode) throw new RangeError(`No block at ${last}`);
    const from = doc.resolve(first);
    const to = doc.resolve(last + lastNode.nodeSize);
    return reverse ? new BlockRangeSelection(to, from) : new BlockRangeSelection(from, to);
  }
}
Selection.jsonID("muharrirBlockRange", BlockRangeSelection);

/** The block selection of a state, if any. */
export function blockSelectionOf(state: EditorState): BlockRangeSelection | null {
  return state.selection instanceof BlockRangeSelection ? state.selection : null;
}

/** Collapse a block selection into a text caret at the end of its first block (or nearest text position). */
export function collapseToText(
  state: EditorState,
  sel: BlockRangeSelection,
  atEnd = true,
): TextSelection | Selection {
  const first = sel.blocks[0];
  if (!first) return Selection.near(state.doc.resolve(sel.from));
  const inner = atEnd ? first.pos + first.node.nodeSize - 1 : first.pos + 1;
  return Selection.near(state.doc.resolve(inner), atEnd ? -1 : 1);
}
