import type { RowPosition } from "../adapter.ts";
import type { Row } from "../model.ts";

/** Where a row dropped on gap `gap` (0 = before the first row, `rows.length` = after the last) should be stored. */
export interface RowMovePlan {
  /** The new position (neighbor ids), or `null` when nothing changes. */
  readonly at: RowPosition | null;
  /** The neighbors the row had before (for the undo entry). */
  readonly previous: RowPosition;
}

/**
 * Plan moving the row at `from` to the gap `gap` among `rows` (the shown order). Dropping on the gap right before or
 * after the row itself changes nothing.
 *
 * @example
 * planRowMove(rows, 0, 3) // { at: { before: rows[3].id }, previous: { before: rows[1].id } }
 * @since 1.0.0
 */
export function planRowMove(rows: readonly Row[], from: number, gap: number): RowMovePlan {
  const row = rows[from];
  const prev = rows[from - 1];
  const next = rows[from + 1];
  const previous: RowPosition = next ? { before: next.id } : prev ? { after: prev.id } : {};
  if (!row || gap === from || gap === from + 1) return { at: null, previous };
  const others = rows.filter((r) => r.id !== row.id);
  const before = others[gap > from ? gap - 1 : gap];
  const last = others[others.length - 1];
  const at: RowPosition | null = before ? { before: before.id } : last ? { after: last.id } : null;
  return { at, previous };
}
