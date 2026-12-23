import {
  Plugin,
  type ProseNode,
  type ResolvedPos,
  Selection,
  TextSelection,
} from "../../kernel/index.ts";

/** Start and end of the outermost table around `$pos` that does not also hold `other`; null when there is none. */
function tableAround($pos: ResolvedPos, other: number): { start: number; end: number } | null {
  for (let d = 1; d <= $pos.depth; d++) {
    if ($pos.node(d).type.spec["tableRole"] !== "table") continue;
    const start = $pos.before(d);
    const end = $pos.after(d);
    if (other <= start || other >= end) return { start, end };
  }
  return null;
}

/**
 * The table's own first or last text position. A range from there to the text outside covers every cell, so deleting
 * or typing over it removes the table cleanly and leaves the paragraph on the far side where it was.
 */
function edgeOf(doc: ProseNode, table: { start: number; end: number }, last: boolean): number {
  const inner = last
    ? Selection.findFrom(doc.resolve(table.end), -1, true)
    : Selection.findFrom(doc.resolve(table.start), 1, true);
  return inner ? (last ? inner.to : inner.from) : last ? table.end : table.start;
}

/**
 * EC-SEL-08: a text selection that starts outside a table and ends in one of its cells (or the other way round) takes
 * the whole table. Half a table is not something a text range can hold: deleting or typing over it used to leave rows
 * with missing cells, or pull the paragraph after the table into a cell. Inside one table the cell selection of the
 * tables plugin applies, and a range that already covers whole tables is left alone.
 */
export function tableEdgeSelectionPlugin(): Plugin {
  return new Plugin({
    appendTransaction(_trs, before, state) {
      const sel = state.selection;
      if (!(sel instanceof TextSelection) || sel.empty || sel.eq(before.selection)) return null;
      const { $anchor, $head } = sel;
      const forward = $anchor.pos < $head.pos;
      const a = tableAround($anchor, $head.pos);
      const h = tableAround($head, $anchor.pos);
      if (!a && !h) return null;
      const anchor = a ? edgeOf(state.doc, a, !forward) : $anchor.pos;
      const head = h ? edgeOf(state.doc, h, forward) : $head.pos;
      if (anchor === $anchor.pos && head === $head.pos) return null;
      return state.tr.setSelection(
        TextSelection.between(state.doc.resolve(anchor), state.doc.resolve(head)),
      );
    },
  });
}
