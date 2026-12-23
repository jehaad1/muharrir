/** One event's place on a day: its minutes and its column among the events it overlaps (a later column is on top). */
export interface Covering {
  readonly from: number;
  readonly to: number;
  readonly column: number;
}

/**
 * How many minutes after its own start an event is first covered by a later one (an event in a higher column that
 * overlaps it), or `null` when nothing covers it. `0` means a card on top starts at or before it.
 *
 * @example
 * coverMinutes({ from: 540, to: 630, column: 0 }, [{ from: 570, to: 645, column: 1 }]); // 30
 * @since 1.0.0
 */
export function coverMinutes(item: Covering, day: readonly Covering[]): number | null {
  let best: number | null = null;
  for (const o of day) {
    if (o.column <= item.column || o.from >= item.to || o.to <= item.from) continue;
    const gap = Math.max(0, o.from - item.from);
    if (best === null || gap < best) best = gap;
  }
  return best;
}
