import { describe, expect, it } from "vitest";
import type { Segment } from "../src/view/calendar-math.ts";
import { LANE_COARSE, LANE_FINE, linesFor } from "../src/view/event-lines.ts";

const seg = (id: string, lane: number, startCol: number, endCol = startCol): Segment => ({
  event: { id, start: 0, end: 0 },
  startCol,
  endCol,
  lane,
  openStart: false,
  openEnd: false,
});
const none = (): boolean => false;

describe("lines of a calendar bar's title", () => {
  it("a bar alone in its column uses the empty lanes under it, never more than three lines", () => {
    const a = seg("a", 0, 2);
    expect(linesFor(a, [a], 1, none, LANE_FINE)).toBe(2);
    expect(linesFor(a, [a], 3, none, LANE_FINE)).toBe(3);
    expect(linesFor(a, [a], 1, none, LANE_COARSE)).toBe(3);
  });
  it("stops above the next bar in any column it covers, and ignores bars beside it", () => {
    const wide = seg("wide", 0, 0, 3);
    const under = seg("under", 1, 3);
    const beside = seg("beside", 1, 5);
    expect(linesFor(wide, [wide, under], 3, none, LANE_FINE)).toBe(1);
    expect(linesFor(wide, [wide, beside], 3, none, LANE_FINE)).toBe(3);
  });
  it('leaves the foot of the week to a "+N more" line', () => {
    const a = seg("a", 0, 1);
    expect(linesFor(a, [a], 1, (c) => c === 1, LANE_FINE)).toBe(1);
  });
  it("above an hour grid the week row has no foot: the bar stays inside its lane", () => {
    const a = seg("a", 0, 1);
    expect(linesFor(a, [a], 1, none, { ...LANE_COARSE, foot: 0 })).toBe(2);
  });
});
