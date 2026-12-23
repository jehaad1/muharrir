import { changedRanges } from "../../internal/transactions.ts";
import {
  Decoration,
  DecorationSet,
  Plugin,
  PluginKey,
  type ProseNode,
} from "../../kernel/index.ts";

/** Plugin key (state: the `scope` decorations of every table header cell). */
export const tableScopeKey: PluginKey<DecorationSet> = new PluginKey("muharrirTableScope");

const isTable = (node: ProseNode): boolean => node.type.spec["tableRole"] === "table";
const isHeader = (node: ProseNode): boolean => node.type.spec["tableRole"] === "header_cell";

/**
 * `scope` of every header cell of one table: `col` when its whole row is headers (a header row), `row` otherwise (a
 * header column). Screen readers use it to announce "column header" / "row header" for the cells it labels.
 */
function scopesOf(table: ProseNode, tablePos: number): Decoration[] {
  const out: Decoration[] = [];
  table.forEach((row, rowOffset) => {
    let all = row.childCount > 0;
    row.forEach((cell) => {
      if (!isHeader(cell)) all = false;
    });
    const rowStart = tablePos + 1 + rowOffset + 1;
    row.forEach((cell, cellOffset) => {
      if (!isHeader(cell)) return;
      const at = rowStart + cellOffset;
      out.push(Decoration.node(at, at + cell.nodeSize, { scope: all ? "col" : "row" }));
    });
  });
  return out;
}

/** The tables touching `[from, to]` of `doc` (an ancestor, or tables inside the range). */
function tablesIn(doc: ProseNode, from: number, to: number): Map<number, ProseNode> {
  const found = new Map<number, ProseNode>();
  const size = doc.content.size;
  const a = Math.max(0, Math.min(from, size));
  const b = Math.max(a, Math.min(to, size));
  const $from = doc.resolve(a);
  for (let d = $from.depth; d > 0; d--) {
    const node = $from.node(d);
    if (isTable(node)) found.set($from.before(d), node);
  }
  if (b > a)
    doc.nodesBetween(a, b, (node, pos) => {
      if (!isTable(node)) return true;
      found.set(pos, node);
      return false;
    });
  return found;
}

/**
 * Adds `scope` to table header cells through decorations (the document stays free of derived attributes). Built once
 * at load; per transaction only the tables the changed ranges touch are recomputed, everything else is mapped.
 */
export function tableScopePlugin(): Plugin<DecorationSet> {
  return new Plugin<DecorationSet>({
    key: tableScopeKey,
    state: {
      init: (_config, state) => {
        const decos: Decoration[] = [];
        state.doc.descendants((node, pos) => {
          if (!isTable(node)) return true;
          decos.push(...scopesOf(node, pos));
          return false;
        });
        return DecorationSet.create(state.doc, decos);
      },
      apply(tr, value) {
        if (!tr.docChanged) return value;
        let set = value.map(tr.mapping, tr.doc);
        for (const [from, to] of changedRanges(tr))
          for (const [pos, node] of tablesIn(tr.doc, from, to)) {
            set = set.remove(set.find(pos, pos + node.nodeSize));
            set = set.add(tr.doc, scopesOf(node, pos));
          }
        return set;
      },
    },
    props: { decorations: (state) => tableScopeKey.getState(state) ?? null },
  });
}
