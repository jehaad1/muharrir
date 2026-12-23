import type { Segment } from "./calendar-math.ts";

/** Lines of text a bar never exceeds, however empty its week is. */
const MAX_LINES = 3;

/** The bar's own space above and below its text, and the gap to the next lane (rem). */
const EDGE = 0.25;

/** Heights the calendar's CSS gives a week row, in one unit (rem): a lane, a line of text, the "+N more" line. */
export interface LaneMetrics {
  readonly lane: number;
  readonly line: number;
  readonly foot: number;
}
/** Matches `--muharrir-cal-lane-size` and the bar's line height for a fine and for a coarse pointer. */
export const LANE_FINE: LaneMetrics = { lane: 1.7, line: 1.2, foot: 1.5 };
export const LANE_COARSE: LaneMetrics = { lane: 2.875, line: 1.2, foot: 1.5 };

/**
 * How many lines of its title a bar can show without touching the bar under it: the free lanes below it in the columns
 * it covers, plus the foot of the week when nothing (a lower bar, a "+N more") uses it there.
 *
 * @param lanes Lanes the week row has room for.
 * @param crowded Whether a column has a "+N more" line.
 */
export function linesFor(
  segment: Segment,
  week: readonly Segment[],
  lanes: number,
  crowded: (col: number) => boolean,
  size: LaneMetrics,
): number {
  const below = week
    .filter(
      (s) => s.lane > segment.lane && s.startCol <= segment.endCol && s.endCol >= segment.startCol,
    )
    .reduce((min, s) => Math.min(min, s.lane), lanes);
  let foot = below >= lanes;
  for (let c = segment.startCol; foot && c <= segment.endCol; c++) foot = !crowded(c);
  const room = (Math.min(below, lanes) - segment.lane) * size.lane + (foot ? size.foot : 0) - EDGE;
  return Math.max(1, Math.min(MAX_LINES, Math.floor(room / size.line)));
}
