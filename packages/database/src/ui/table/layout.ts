import type { Field, View } from "../../model.ts";
import { widthOf } from "../../view/model.ts";

/** Fixed pixel sizes of the grid (rows are fixed-height so windowing needs no measuring). */
export const GRID = {
  row: 36,
  rowWrap: 76,
  header: 36,
  footer: 36,
  lead: 72,
  groupRow: 32,
} as const;

/** Row, header and footer heights for the main pointer: a finger gets rows of a full touch target. */
export interface GridSizes {
  readonly row: number;
  readonly rowWrap: number;
  readonly header: number;
  readonly footer: number;
  /** Width of the leading cell (select, drag, row menu). */
  readonly lead: number;
}
const COARSE: GridSizes = { row: 44, rowWrap: 80, header: 44, footer: 44, lead: 88 };

/** The grid's sizes for a fine or a coarse pointer. */
export const gridSizes = (coarse: boolean): GridSizes => (coarse ? COARSE : GRID);

/** The first column names the row: it gets the room a title needs until someone resizes it. */
const TITLE = 240;

/** One column's geometry. */
export interface Column {
  readonly field: Field;
  readonly width: number;
  /** Offset from the inline start of the row (px); frozen columns stick at this offset. */
  readonly offset: number;
  readonly frozen: boolean;
}

/** Columns with widths, cumulative offsets and the frozen flag (first `view.frozenFields` fields stick at the inline start). */
export function columnsOf(
  view: View,
  fields: readonly Field[],
  live: Readonly<Record<string, number>>,
  lead: number = GRID.lead,
): readonly Column[] {
  let offset: number = lead;
  const frozenCount = view.frozenFields ?? 0;
  return fields.map((field, i) => {
    const width = live[field.id] ?? widthOf(view, field.id, i === 0 ? TITLE : undefined);
    const col: Column = { field, width, offset, frozen: i < frozenCount };
    offset += width;
    return col;
  });
}

/** Width of the leading cell: where the first column starts. */
const leadOf = (columns: readonly Column[]): number => columns[0]?.offset ?? GRID.lead;

/** Total row width in px. */
export const totalWidth = (columns: readonly Column[]): number =>
  columns.reduce<number>((sum, c) => sum + c.width, leadOf(columns));

/** CSS grid template of a row. */
export const templateOf = (columns: readonly Column[]): string =>
  `${leadOf(columns)}px ${columns.map((c) => `${c.width}px`).join(" ")}`;
