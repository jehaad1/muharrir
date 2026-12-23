import type { RowPosition } from "../adapter.ts";
import type { CellValue, Field, Row, RowId } from "../model.ts";
import type { RowGroup } from "../query.ts";
import { cellOf, type ValueContext } from "../values.ts";

/** What moving a card does. */
export interface BoardMovePlan {
  /** New value of the group field (omitted when the card stays in its column). */
  readonly patch: Readonly<Record<string, CellValue>> | null;
  /** New position among the rows (omitted when the sort is not manual or nothing moves). */
  readonly at: RowPosition | null;
  /** Nothing would change. */
  readonly noop: boolean;
}

/**
 * Plan dropping `row` into column `to` at `index` (0 = first). Moving between columns rewrites the group field
 * (single select: the new option; multi-select: swap the source option for the target; empty column: clears);
 * the card is placed before the card now at `index`, or after the last one. With a sort active the manual order is
 * not shown, so `at` is `null` (the card lands by its sort key).
 *
 * @example
 * planBoardMove({ row, field, from: "todo", to: "done", index: 0, columns, manual: true, ctx })
 * @since 1.0.0
 */
export function planBoardMove(input: {
  readonly row: Row;
  readonly field: Field;
  readonly from: string | null;
  readonly to: string | null;
  readonly index: number;
  readonly columns: readonly RowGroup[];
  readonly manual: boolean;
  readonly ctx: ValueContext;
}): BoardMovePlan {
  const { row, field, from, to, index, columns, manual, ctx } = input;
  const target = columns.find((c) => c.key === to)?.rows.filter((r) => r.id !== row.id) ?? [];
  const sameColumn = from === to;
  let patch: Record<string, CellValue> | null = null;
  if (!sameColumn) {
    const current = cellOf(row, field, ctx);
    if (field.type === "multiSelect") {
      const ids = (Array.isArray(current) ? current.map(String) : []).filter((id) => id !== from);
      if (to !== null && !ids.includes(to)) ids.push(to);
      patch = { [field.id]: ids.length > 0 ? ids : null } as Record<string, CellValue>;
    } else if (field.type === "checkbox") {
      patch = { [field.id]: to === "true" };
    } else {
      patch = { [field.id]: to } as Record<string, CellValue>;
    }
  }
  let at: RowPosition | null = null;
  if (manual) {
    const here = columns.find((c) => c.key === from)?.rows.findIndex((r) => r.id === row.id) ?? -1;
    if (!(sameColumn && (here === index || here + 1 === index))) {
      const before = target[Math.min(index, target.length)];
      const after = target[target.length - 1];
      at =
        index < target.length && before
          ? { before: before.id }
          : after
            ? { after: after.id }
            : null;
    }
  }
  return { patch, at, noop: patch === null && at === null };
}

/** Column index to move to for the keyboard (`Alt+Arrow`): `-1` / `+1` in *reading* direction, clamped. */
export function neighbourColumn(
  columns: readonly RowGroup[],
  from: string | null,
  step: -1 | 1,
): string | null | undefined {
  const at = columns.findIndex((c) => c.key === from);
  const next = columns[at + step];
  return next === undefined ? undefined : next.key;
}

/** Position of a row inside its column (for keyboard reordering with Alt+Up/Down). */
export function reorderWithin(rows: readonly Row[], id: RowId, step: -1 | 1): RowPosition | null {
  const i = rows.findIndex((r) => r.id === id);
  const other = rows[i + step];
  if (i < 0 || !other) return null;
  return step < 0 ? { before: other.id } : { after: other.id };
}
