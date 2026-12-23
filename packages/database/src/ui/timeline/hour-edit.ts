import type { CellValue } from "../../model.ts";
import { moveTimed, resizeTimed, resizeTimedStart } from "../../view/time-math.ts";
import type { BarEdit } from "../../view/timeline-math.ts";

/**
 * The cell updates for dragging a TIMED bar (hour zoom) or pressing Alt+Arrow by `minutes`: with one date field the
 * range is moved / resized; with separate start and end fields the matching field moves, and an edge never crosses the
 * other. Moves keep the wall-clock time across DST changes (`zone`).
 *
 * @example
 * planHourEdit({ kind: "move", minutes: 30, startField: "s", endField: null, start: "2026-03-10T09:00:00.000Z", end: null, zone: "UTC" })
 * // { s: "2026-03-10T09:30:00.000Z" }
 * @since 1.0.0
 */
export function planHourEdit(input: {
  readonly kind: BarEdit;
  readonly minutes: number;
  readonly startField: string;
  readonly endField: string | null;
  readonly start: CellValue;
  readonly end: CellValue;
  readonly zone: string;
}): Readonly<Record<string, CellValue>> {
  const { kind, minutes, startField, endField, start, end, zone } = input;
  if (endField === null || endField === startField) {
    if (kind === "move") return { [startField]: moveTimed(start, minutes, 0, zone) };
    if (kind === "start") return { [startField]: resizeTimedStart(start, minutes, zone) };
    return { [startField]: resizeTimed(start, minutes) };
  }
  if (kind === "move")
    return {
      [startField]: moveTimed(start, minutes, 0, zone),
      [endField]: moveTimed(end, minutes, 0, zone),
    };
  if (kind === "start") return { [startField]: moveTimed(start, minutes, 0, zone) };
  return { [endField]: moveTimed(end, minutes, 0, zone) };
}
