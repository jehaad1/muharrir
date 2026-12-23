import type { CommandProps, ProseNode, ResolvedPos, Transaction } from "../../kernel/index.ts";
import { CellSelection, TableMap } from "../../kernel/tables.ts";

/** The nearest table around a resolved position: its node and the position where its content starts. */
function tableAround(
  $pos: ResolvedPos,
): { readonly node: ProseNode; readonly start: number } | null {
  for (let d = $pos.depth; d >= 0; d--)
    if ($pos.node(d).type.spec["tableRole"] === "table")
      return { node: $pos.node(d), start: $pos.start(d) };
  return null;
}

/** Everything a table holds that is not a column; the paste cleaner may have put a formatting wrapper around it all. */
const NOT_COLUMNS = /^(?:tbody|thead|tfoot|tr|caption)$/i;

function columnsOf(parent: Element): Element[] {
  return [...parent.children].flatMap((child) => {
    if (NOT_COLUMNS.test(child.tagName)) return [];
    return child.tagName === "COL" && parent.tagName === "COLGROUP" ? [child] : columnsOf(child);
  });
}

/**
 * The width a pasted cell brings: its own `colwidth`, or the `width` of its `<col>`. TipTap's own reader finds the
 * `<col>` with a query of the table per cell, half the time of pasting a long page of tables; this one walks to it.
 */
export function readCellWidth(cell: HTMLElement): number[] | null {
  const own = cell.getAttribute("colwidth");
  if (own) return own.split(",").map((width) => Number.parseInt(width, 10));
  const table = cell.closest("table");
  const columns = table ? columnsOf(table) : [];
  if (!columns.length || !cell.parentElement) return null;
  const width = columns[[...cell.parentElement.children].indexOf(cell)]?.getAttribute("width");
  return width ? [Number.parseInt(width, 10)] : null;
}

/** Write `width` into the `colwidth` of every cell crossing `column` (spanned cells get their share). */
function writeWidth(
  tr: Transaction,
  table: ProseNode,
  start: number,
  column: number,
  width: number,
): void {
  const map = TableMap.get(table);
  const done = new Set<number>();
  for (let row = 0; row < map.height; row++) {
    const pos = map.map[row * map.width + column];
    if (pos === undefined || done.has(pos)) continue;
    done.add(pos);
    const cell: ProseNode | null = table.nodeAt(pos);
    if (!cell) continue;
    const span = Number(cell.attrs["colspan"]) || 1;
    const widths = Array.isArray(cell.attrs["colwidth"])
      ? [...(cell.attrs["colwidth"] as number[])] // as-ok: sanitized numeric array
      : new Array<number>(span).fill(0);
    widths[column - map.colCount(pos)] = width;
    tr.setNodeMarkup(start + pos, undefined, { ...cell.attrs, colwidth: widths });
  }
}

/** `setColumnWidth` / `distributeColumns`: the commands the UI's resize controller (and agents) use. */
export function columnWidthCommands(minWidth: number): Record<string, unknown> {
  return {
    /**
     * Set the width (px) of the table column that holds the cell at `cellPos` (column index when `column` is given).
     * One transaction; clamps to the minimum.
     */
    setColumnWidth:
      (args: { cellPos: number; width: number; column?: number }) =>
      ({ state, dispatch }: CommandProps): boolean => {
        const found = tableAround(state.doc.resolve(args.cellPos));
        if (!found) return false;
        const rect = TableMap.get(found.node).findCell(args.cellPos - found.start);
        const column = args.column ?? rect.right - 1;
        const width = Math.max(minWidth, Math.min(2000, Math.round(args.width)));
        if (dispatch) {
          const tr = state.tr;
          writeWidth(tr, found.node, found.start, column, width);
          dispatch(tr);
        }
        return true;
      },
    /** Reset every column of the table at the caret to automatic width. */
    distributeColumns:
      () =>
      ({ state, dispatch }: CommandProps): boolean => {
        const found = tableAround(state.selection.$from);
        if (!found) return false;
        if (!dispatch) return true;
        const tr = state.tr;
        found.node.descendants((cell, pos) => {
          const role = cell.type.spec["tableRole"];
          if (role !== "cell" && role !== "header_cell") return true; // rows: look inside
          if (cell.attrs["colwidth"] !== null)
            tr.setNodeMarkup(found.start + pos, undefined, { ...cell.attrs, colwidth: null });
          return false;
        });
        dispatch(tr);
        return true;
      },
  };
}

export { CellSelection };
