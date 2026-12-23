/** Spacing used when appending rows (leaves room for ~50 halvings between neighbors). */
const STEP = 1024;

/**
 * Fractional index for a row inserted between `before` and `after` (either may be absent = the start / end).
 * Pure: the result is strictly between the neighbors, so concurrent inserts never renumber other rows.
 *
 * @example
 * orderBetween(1, 2) // 1.5
 * @since 1.0.0
 */
export function orderBetween(before: number | undefined, after: number | undefined): number {
  if (before === undefined && after === undefined) return STEP;
  if (before === undefined) return (after as number) - STEP; // as-ok: one side is defined
  if (after === undefined) return before + STEP;
  return (before + after) / 2;
}

/** True when two neighbors are too close for another halving (the adapter should renumber). */
export const needsRenumber = (a: number, b: number): boolean => Math.abs(b - a) < 1e-9;
