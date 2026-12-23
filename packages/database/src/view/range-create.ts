import type { CellValue } from "../model.ts";
import { isoDay } from "./calendar-math.ts";
import { DAY_MINUTES, SNAP_MINUTES, slotToIso } from "./time-math.ts";

/**
 * The date cell a drag across days creates: one day stays a plain date, several become a `{start, end}` range
 * (inclusive, in either drag direction).
 *
 * @example
 * dayRangeCell(Date.UTC(2026, 2, 12), Date.UTC(2026, 2, 10)) // { start: "2026-03-10", end: "2026-03-12" }
 * @since 1.0.0
 */
export function dayRangeCell(a: number, b: number): CellValue {
  const [start, end] = a <= b ? [a, b] : [b, a];
  return start === end ? isoDay(start) : { start: isoDay(start), end: isoDay(end) };
}

/**
 * The timed cell a drag down a day column creates: `from` and `to` are minutes of the day (any order), snapped to the
 * grid, at least one slot long and kept inside the day; instants resolve in `zone` (DST-safe).
 *
 * @example
 * timeRangeCell(day, 600, 540, "UTC") // 09:00 → 10:00
 * @since 1.0.0
 */
export function timeRangeCell(day: number, from: number, to: number, zone: string): CellValue {
  const snap = (m: number): number => Math.round(m / SNAP_MINUTES) * SNAP_MINUTES;
  let start = Math.max(0, Math.min(DAY_MINUTES - SNAP_MINUTES, snap(Math.min(from, to))));
  let end = Math.min(DAY_MINUTES, snap(Math.max(from, to)));
  if (end - start < SNAP_MINUTES) end = Math.min(DAY_MINUTES, start + SNAP_MINUTES);
  start = Math.min(start, end - SNAP_MINUTES);
  return { start: slotToIso(day, start, zone), end: slotToIso(day, end, zone) };
}
