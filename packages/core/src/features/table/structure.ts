import { type CommandProps, Selection, type Transaction } from "../../kernel/index.ts";
import {
  addColumn,
  addRow,
  CellSelection,
  moveTableColumn,
  moveTableRow,
  removeColumn,
  removeRow,
  selectedRect,
  TableMap,
  type TableRect,
} from "../../kernel/tables.ts";
import { sortTableCommand } from "./sort-command.ts";

/** Which way a line of cells runs. */
export type TableAxis = "row" | "column";

/** Arguments naming one line of a table (the table is found by position, so the selection may be anywhere). */
export interface TableLine {
  readonly tablePos: number;
  readonly axis: TableAxis;
  readonly index: number;
}

/** The rectangle covering a whole table (what `addRow` / `addColumn` expect), or `null` when `pos` is not a table. */
function wholeTable(doc: CommandProps["state"]["doc"], tablePos: number): TableRect | null {
  if (!Number.isInteger(tablePos) || tablePos < 0 || tablePos >= doc.content.size) return null;
  const table = doc.nodeAt(tablePos);
  if (table?.type.spec["tableRole"] !== "table") return null;
  const map = TableMap.get(table);
  return {
    left: 0,
    top: 0,
    right: map.width,
    bottom: map.height,
    tableStart: tablePos + 1,
    map,
    table,
  };
}

const size = (rect: TableRect, axis: TableAxis): number =>
  axis === "row" ? rect.map.height : rect.map.width;

/** Is every cell of the line free of text and media (an empty line is the only kind a shrinking drag may remove)? */
function lineIsEmpty(rect: TableRect, axis: TableAxis, index: number): boolean {
  const { map, table } = rect;
  const count = axis === "row" ? map.width : map.height;
  for (let k = 0; k < count; k++) {
    const at = map.map[axis === "row" ? index * map.width + k : k * map.width + index];
    const cell = at === undefined ? null : table.nodeAt(at);
    if (!cell) continue;
    if (Number(cell.attrs["colspan"]) > 1 || Number(cell.attrs["rowspan"]) > 1) return false;
    if (
      cell.textContent !== "" ||
      cell.childCount > 1 ||
      cell.firstChild?.type.name !== "paragraph"
    )
      return false;
  }
  return true;
}

/**
 * Commands that act on a whole row or column by index, so grips, edge handles and the keyboard share one code path.
 * Each is exactly one transaction (one undo step) and returns `false` instead of throwing for a bad index.
 *
 * - `selectTableLine` — a `CellSelection` over the line (what the grips click does);
 * - `moveTableLine` — reorder a line (prosemirror-tables handles spans, widths and headers);
 * - `insertTableLines` — add `count` lines at `at` in one step (the edge handle's drag);
 * - `trimTableLines` — remove up to `count` EMPTY trailing lines (dragging an edge handle back).
 */
export function tableStructureCommands(): Record<string, unknown> {
  /** Move the line the selection is in one step (the keyboard form of dragging a grip). */
  const step =
    (axis: TableAxis, delta: -1 | 1) =>
    () =>
    (props: CommandProps): boolean => {
      let rect: ReturnType<typeof selectedRect>;
      try {
        rect = selectedRect(props.state);
      } catch {
        return false; // the selection is not inside a table
      }
      const index = axis === "row" ? rect.top : rect.left;
      return (
        props.commands as unknown as {
          moveTableLine: (a: TableLine & { to: number }) => boolean;
        }
      ).moveTableLine({ tablePos: rect.tableStart - 1, axis, index, to: index + delta });
    };
  return {
    moveRowUp: step("row", -1),
    moveRowDown: step("row", 1),
    moveColumnBefore: step("column", -1),
    moveColumnAfter: step("column", 1),
    selectTableLine: (line: TableLine) => (props: CommandProps) => {
      const rect = wholeTable(props.state.doc, line.tablePos);
      if (!rect || line.index < 0 || line.index >= size(rect, line.axis)) return false;
      const { map, tableStart } = rect;
      const first = line.axis === "row" ? line.index * map.width : line.index;
      const lastCell =
        line.axis === "row"
          ? line.index * map.width + map.width - 1
          : (map.height - 1) * map.width + line.index;
      const anchor = map.map[first];
      const head = map.map[lastCell];
      if (anchor === undefined || head === undefined) return false;
      if (props.dispatch) {
        const doc = props.state.doc;
        const $a = doc.resolve(tableStart + anchor);
        const $h = doc.resolve(tableStart + head);
        props.dispatch(props.tr.setSelection(new CellSelection($a, $h)));
      }
      return true;
    },
    moveTableLine: (args: TableLine & { to: number }) => (props: CommandProps) => {
      const rect = wholeTable(props.state.doc, args.tablePos);
      if (!rect) return false;
      const n = size(rect, args.axis);
      if (args.index < 0 || args.index >= n || args.to < 0 || args.to >= n) return false;
      if (args.index === args.to) return true;
      // prosemirror-tables moves "the selected line", so select the origin line first (inside the same transaction).
      const { map, tableStart } = rect;
      const firstCell = args.axis === "row" ? args.index * map.width : args.index;
      const lastCell =
        args.axis === "row"
          ? args.index * map.width + map.width - 1
          : (map.height - 1) * map.width + args.index;
      const a = map.map[firstCell];
      const h = map.map[lastCell];
      if (a === undefined || h === undefined) return false;
      const doc = props.state.doc;
      const staged = props.state.apply(
        props.state.tr.setSelection(
          new CellSelection(doc.resolve(tableStart + a), doc.resolve(tableStart + h)),
        ),
      );
      const move = args.axis === "row" ? moveTableRow : moveTableColumn;
      let moved = null as Transaction | null;
      const ok = move({ from: args.index, to: args.to, select: true, pos: tableStart })(
        staged,
        (tr) => {
          moved = tr;
        },
      );
      const result = moved as Transaction | null; // as-ok: assigned by the dispatch callback above
      if (!ok || !result) return false;
      if (props.dispatch) {
        // TipTap commands edit the shared transaction (`props.tr`): replay the move's steps on it.
        const tr = props.tr;
        for (const step of result.steps) tr.step(step);
        tr.setSelection(Selection.fromJSON(tr.doc, result.selection.toJSON()));
      }
      return true;
    },
    insertTableLines:
      (args: { tablePos: number; axis: TableAxis; at: number; count: number }) =>
      (props: CommandProps) => {
        const first = wholeTable(props.state.doc, args.tablePos);
        const count = Math.min(Math.max(1, Math.floor(args.count)), 50);
        if (!first || args.at < 0 || args.at > size(first, args.axis)) return false;
        if (!props.dispatch) return true;
        const tr = props.tr;
        // The helpers differ: `addRow` reads the table as it is NOW, `addColumn` maps its positions through every step
        // of the transaction (so it wants the table as it was when the transaction began).
        for (let k = 0; k < count; k++) {
          if (args.axis === "column") addColumn(tr, first, args.at);
          else {
            const rect = wholeTable(tr.doc, args.tablePos);
            if (!rect) return false;
            addRow(tr, rect, args.at);
          }
        }
        props.dispatch(tr);
        return true;
      },
    sortTable: sortTableCommand,
    trimTableLines:
      (args: { tablePos: number; axis: TableAxis; count: number }) => (props: CommandProps) => {
        const first = wholeTable(props.state.doc, args.tablePos);
        if (!first) return false;
        // Count the empty lines at the end, never taking the last remaining line.
        let removable = 0;
        const total = size(first, args.axis);
        while (
          removable < args.count &&
          removable < total - 1 &&
          lineIsEmpty(first, args.axis, total - 1 - removable)
        )
          removable++;
        if (removable === 0) return false;
        if (!props.dispatch) return true;
        const tr = props.tr;
        // Last line first, on the table as it is now (see insertTableLines).
        for (let k = 0; k < removable; k++) {
          const rect = wholeTable(tr.doc, args.tablePos);
          if (!rect) return false;
          const last = size(rect, args.axis) - 1;
          if (args.axis === "row") removeRow(tr, rect, last);
          else removeColumn(tr, rect, last);
        }
        props.dispatch(tr);
        return true;
      },
  };
}
