import { Fragment, type ProseNode, type Transaction } from "../kernel/index.ts";
import { detectKeyType, isMixed, keysOf, orderOfLevels, type SortLevel } from "./keys.ts";
import type { SortOptions, SortReport } from "./sort.ts";

/** The cell of `row` that covers grid column `column` (column spans counted; data rows never have row spans). */
export function cellAt(row: ProseNode, column: number): ProseNode | null {
  let at = 0;
  let found: ProseNode | null = null;
  row.forEach((cell) => {
    const span = Math.max(1, Number(cell.attrs["colspan"] ?? 1));
    if (found === null && column >= at && column < at + span) found = cell;
    at += span;
  });
  return found;
}

/** The grid width: the widest row measured in column spans. */
function gridWidth(table: ProseNode): number {
  let width = 0;
  table.forEach((row) => {
    let w = 0;
    row.forEach((cell) => {
      w += Math.max(1, Number(cell.attrs["colspan"] ?? 1));
    });
    width = Math.max(width, w);
  });
  return width;
}

const refused = (reason: NonNullable<SortReport["refused"]>): SortReport => ({
  changed: false,
  sorted: 0,
  skipped: 0,
  kind: "text",
  mixed: false,
  headerRows: 0,
  refused: reason,
});

/** Leading rows made only of header cells (what `auto` keeps at the top). */
function headerRowCount(table: ProseNode): number {
  let n = 0;
  for (; n < table.childCount; n++) {
    const row = table.child(n);
    if (row.childCount === 0) break;
    let allHeaders = true;
    row.forEach((cell) => {
      if (cell.type.spec["tableRole"] !== "header_cell") allHeaders = false;
    });
    if (!allHeaders) break;
  }
  // A table that is nothing but header cells has no data to sort: treat the first row as the header.
  return n === table.childCount ? Math.min(1, n) : n;
}

/** Does a cell cross the border of the sorted region (a header cell reaching into the data) or span data rows? */
function hasMergedRows(table: ProseNode, headerRows: number): boolean {
  for (let r = 0; r < table.childCount; r++) {
    let blocked = false;
    table.child(r).forEach((cell) => {
      const rowspan = Number(cell.attrs["rowspan"] ?? 1);
      if (rowspan > 1 && (r >= headerRows || r + rowspan > headerRows)) blocked = true;
    });
    if (blocked) return true;
  }
  return false;
}

/**
 * Sort the data rows of the table at `tablePos` by the text of one column, as ONE replace step (EC-SRT-03/04/05).
 * The header rows (leading rows of header cells, or `options.header`) stay on top; rows are moved, not recreated, so
 * their attributes, ids and every cell's span survive. A table with merged rows in the sorted region — or a header cell
 * that reaches into it — is refused (`merged-cells`) rather than corrupted; column spans are fine (they move with the
 * row). The key is the cell covering the column; `auto` detects numbers (also currency, percent, Arabic-Indic digits),
 * dates and text, and sorts mixed columns as text, reporting `mixed`.
 */
export function sortTableRows(
  tr: Transaction,
  tablePos: number,
  options: SortOptions = {},
): SortReport {
  const table = tr.doc.nodeAt(tablePos);
  if (table?.type.spec["tableRole"] !== "table") return refused("not-found");
  const column = options.column ?? 0;
  if (!Number.isInteger(column) || column < 0 || column >= gridWidth(table))
    return refused("column-out-of-range");
  const headerRows =
    options.header === undefined || options.header === "auto"
      ? headerRowCount(table)
      : Math.max(0, Math.min(options.header, table.childCount));
  if (hasMergedRows(table, headerRows)) return refused("merged-cells");
  const rows: ProseNode[] = [];
  const starts: number[] = [];
  table.forEach((row, offset, i) => {
    if (i < headerRows) return;
    rows.push(row);
    starts.push(tablePos + 1 + offset);
  });
  if (rows.length < 2) return { ...refused("too-few"), headerRows };

  const thens = options.thenBy ?? [];
  for (const extra of thens)
    if (!Number.isInteger(extra.column) || extra.column < 0 || extra.column >= gridWidth(table))
      return { ...refused("column-out-of-range"), headerRows };
  const levelsInput = [
    { column, direction: options.direction, by: options.by ?? "auto" },
    ...thens.map((x) => ({ column: x.column, direction: x.direction, by: x.by ?? "auto" })),
  ];
  let kind: SortReport["kind"] = "text";
  let mixed = false;
  const levels: SortLevel[] = levelsInput.map((lv, i) => {
    const texts = rows.map((row) => cellAt(row, lv.column)?.textContent ?? "");
    const by = lv.by;
    const levelKind = typeof by === "function" ? "text" : by === "auto" ? detectKeyType(texts) : by;
    if (i === 0) kind = levelKind;
    if (by === "auto" && levelKind === "text" && isMixed(texts)) mixed = true;
    const keys = typeof by === "function" ? rows.map((row) => by(row)) : keysOf(texts, levelKind);
    return { keys, options: { ...options, ...(lv.direction ? { direction: lv.direction } : {}) } };
  });
  const order = orderOfLevels(levels);
  const base = {
    sorted: rows.length,
    skipped: 0,
    kind,
    mixed,
    headerRows,
    refused: null,
    levels: levels.length,
  };
  if (order.every((o, k) => o === k)) return { ...base, changed: false };
  const first = starts[0];
  const lastRow = rows[rows.length - 1];
  const lastStart = starts[starts.length - 1];
  if (first === undefined || !lastRow || lastStart === undefined)
    return { ...base, changed: false };
  tr.replaceWith(
    first,
    lastStart + lastRow.nodeSize,
    Fragment.fromArray(order.map((o) => rows[o] as ProseNode)), // as-ok: order is a permutation of rows
  );
  return { ...base, changed: true };
}
