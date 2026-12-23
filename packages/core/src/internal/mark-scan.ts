import {
  combineTransactionSteps,
  type EditorState,
  getChangedRanges,
  type MarkType,
  type ProseNode,
  type Transaction,
} from "../kernel/index.ts";
import { type DocRange, fromRemote, type MarkScanner } from "./lazy-marks.ts";

/** One textblock and its position (the position before it). */
export interface BlockAt {
  readonly node: ProseNode;
  readonly pos: number;
}

/** A range of a textblock (offsets in its content: a letter counts one, an inline atom counts one) and its mark. */
export interface MarkSpan {
  readonly from: number;
  readonly to: number;
  readonly attrs: Readonly<Record<string, unknown>>;
}

/** The text of a textblock with every inline atom (a chip, a line break) as one U+FFFC, so offsets match positions. */
export const flatText = (node: ProseNode): string => {
  let out = "";
  node.forEach((child) => {
    out += child.isText ? (child.text ?? "") : "\uFFFC";
  });
  return out;
};

/**
 * The textblocks a group of transactions touched, plus the one the caret left (a word is finished when the caret moves
 * away from it, not only when a space follows). Each once, in document order.
 */
function touchedTextblocks(
  transactions: readonly Transaction[],
  oldState: EditorState,
  newState: EditorState,
  changed: DocRange[],
): BlockAt[] {
  const out = new Map<number, ProseNode>();
  const add = (from: number, to: number): void => textblocksIn(newState, from, to, out);
  if (transactions.some((tr) => tr.docChanged)) {
    const tr = combineTransactionSteps(oldState.doc, [...transactions]);
    for (const { newRange } of getChangedRanges(tr)) {
      changed.push([newRange.from, newRange.to]);
      add(newRange.from - 1, newRange.to + 1);
    }
  }
  // The caret left a block: map its old place into the new document and look at that block again.
  const mapping = transactions.reduce<{ map: (pos: number) => number }>(
    (acc, tr) => ({ map: (pos) => tr.mapping.map(acc.map(pos)) }),
    { map: (pos) => pos },
  );
  const oldHead = oldState.selection.$head;
  // Any caret move re-reads the block it left (one block: arrow keys stay cheap).
  if (oldHead.parent.isTextblock && !oldState.selection.eq(newState.selection)) {
    const at = Math.min(newState.doc.content.size, mapping.map(oldHead.pos));
    add(at, at);
  }
  return [...out.entries()].sort((a, b) => a[0] - b[0]).map(([pos, node]) => ({ pos, node }));
}

/** The spans of one mark in a textblock, merged where the mark runs on across text nodes with the same attributes. */
export function markSpans(block: ProseNode, type: MarkType): MarkSpan[] {
  const spans: { from: number; to: number; attrs: Readonly<Record<string, unknown>> }[] = [];
  block.forEach((child, offset) => {
    const mark = child.marks.find((m) => m.type === type);
    if (!mark) return;
    const last = spans[spans.length - 1];
    if (last && last.to === offset && sameAttrs(last.attrs, mark.attrs))
      last.to = offset + child.nodeSize;
    else spans.push({ from: offset, to: offset + child.nodeSize, attrs: mark.attrs });
  });
  return spans;
}

const sameAttrs = (
  a: Readonly<Record<string, unknown>>,
  b: Readonly<Record<string, unknown>>,
): boolean => {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) if (a[k] !== b[k]) return false;
  return true;
};

/**
 * Make a textblock's marks of `type` exactly `want`: spans that are no longer wanted lose the mark, wanted spans that
 * are missing get it. Steps go into `tr`; true when anything changed.
 */
export function syncMarks(
  tr: Transaction,
  block: BlockAt,
  type: MarkType,
  want: readonly MarkSpan[],
): boolean {
  const start = block.pos + 1;
  const have = markSpans(block.node, type);
  const same = (a: MarkSpan, b: MarkSpan): boolean =>
    a.from === b.from && a.to === b.to && sameAttrs(a.attrs, b.attrs);
  let changed = false;
  for (const h of have)
    if (!want.some((w) => same(w, h))) {
      tr.removeMark(start + h.from, start + h.to, type);
      changed = true;
    }
  for (const w of want)
    if (!have.some((h) => same(w, h))) {
      tr.addMark(start + w.from, start + w.to, type.create(w.attrs));
      changed = true;
    }
  return changed;
}

/** Where the caret sits inside this block (an offset in its content), or null when it is elsewhere. */
export function caretIn(state: EditorState, block: BlockAt): number | null {
  const { $head, empty } = state.selection;
  if (!empty || $head.pos <= block.pos || $head.pos > block.pos + block.node.nodeSize - 1)
    return null;
  return $head.parentOffset;
}

/** Collect the textblocks overlapping `from..to` into `out` (keyed by position). */
function textblocksIn(
  state: EditorState,
  from: number,
  to: number,
  out: Map<number, ProseNode>,
): void {
  const size = state.doc.content.size;
  state.doc.nodesBetween(Math.max(0, from), Math.min(size, to), (node, pos) => {
    if (node.isTextblock) {
      out.set(pos, node);
      return false;
    }
    return true;
  });
}

/**
 * The scanner of a text-driven mark: `want` says which spans of a textblock should carry it (given the ranges of the
 * document that changed), and the marks follow, for the blocks an edit touched (O(edit)) or for remembered ranges.
 * `keepHistory` makes the steps part of the user's undo step when the edit was.
 */
export function markScanner(
  type: MarkType,
  want: (state: EditorState, block: BlockAt, changed: readonly DocRange[]) => MarkSpan[],
  keepHistory: boolean,
): MarkScanner {
  const apply = (
    state: EditorState,
    blocks: readonly BlockAt[],
    ranges: readonly DocRange[],
  ): Transaction | null => {
    const tr = state.tr;
    let changed = false;
    for (const block of blocks)
      changed = syncMarks(tr, block, type, want(state, block, ranges)) || changed;
    return changed ? tr : null;
  };
  return {
    sync(transactions, oldState, newState) {
      if (fromRemote(transactions)) return null;
      const changed: DocRange[] = [];
      const blocks = touchedTextblocks(transactions, oldState, newState, changed);
      const tr = blocks.length === 0 ? null : apply(newState, blocks, changed);
      return tr && keepHistory
        ? tr.setMeta(
            "addToHistory",
            transactions.some((t) => t.getMeta("addToHistory") !== false),
          )
        : tr;
    },
    rescan(state, ranges: readonly DocRange[]) {
      const out = new Map<number, ProseNode>();
      for (const [from, to] of ranges) textblocksIn(state, from - 1, to + 1, out);
      const blocks = [...out.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([pos, node]) => ({ pos, node }));
      return apply(state, blocks, ranges);
    },
  };
}
