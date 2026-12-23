import { describe, expect, it } from "vitest";
import {
  blockCovers,
  GAP_REACH,
  HANDLE_GUTTER,
  inHandleZone,
  LINE_END_SLACK,
  nearestHit,
} from "../src/geometry/hover-zone.ts";

const body = { left: 500, right: 1200, top: 200, bottom: 1000 };

describe("EC-HND-04 the handle stays with the row the pointer is on", () => {
  it("counts the gutter where the handle lives (LTR: left of the column)", () => {
    expect(inHandleZone(body, 500 - 4, 300, false)).toBe(true); // between the handle and the text
    expect(inHandleZone(body, 500 - 40, 300, false)).toBe(true); // on the handle
    expect(inHandleZone(body, 500 - HANDLE_GUTTER, 300, false)).toBe(true);
    expect(inHandleZone(body, 500 - HANDLE_GUTTER - 1, 300, false)).toBe(false);
  });

  it("counts a little past the end of the line (LTR: right of the column)", () => {
    expect(inHandleZone(body, 1200 + 30, 300, false)).toBe(true);
    expect(inHandleZone(body, 1200 + LINE_END_SLACK, 300, false)).toBe(true);
    expect(inHandleZone(body, 1200 + LINE_END_SLACK + 1, 300, false)).toBe(false);
  });

  it("mirrors in RTL: the gutter is on the right, the slack on the left", () => {
    expect(inHandleZone(body, 1200 + 40, 300, true)).toBe(true);
    expect(inHandleZone(body, 1200 + HANDLE_GUTTER + 1, 300, true)).toBe(false);
    expect(inHandleZone(body, 500 - LINE_END_SLACK, 300, true)).toBe(true);
    expect(inHandleZone(body, 500 - LINE_END_SLACK - 1, 300, true)).toBe(false);
  });

  it("is only as tall as the text: above or below it the handle goes", () => {
    expect(inHandleZone(body, 700, 199, false)).toBe(false);
    expect(inHandleZone(body, 700, 1001, false)).toBe(false);
    expect(inHandleZone(body, 700, 200, false)).toBe(true);
  });

  // Rows of three blocks with air between them: [200, 240) gap [260, 300) gap [340, 380).
  const rows = [
    { id: "a", top: 200, bottom: 240 },
    { id: "b", top: 260, bottom: 300 },
    { id: "c", top: 340, bottom: 380 },
  ];
  const probe = (y: number) => rows.find((r) => y >= r.top && y < r.bottom)?.id ?? null;

  it("on a line, that line", () => {
    expect(nearestHit(probe, 220)).toBe("a");
    expect(nearestHit(probe, 299)).toBe("b");
  });

  it("in the air between two blocks, the nearer one, switching at the middle", () => {
    expect(nearestHit(probe, 243)).toBe("a");
    expect(nearestHit(probe, 257)).toBe("b");
    expect(nearestHit(probe, 305)).toBe("b");
    expect(nearestHit(probe, 335)).toBe("c");
    // Every point of the gap belongs to one of its two neighbors: the handle never blinks out while crossing it.
    for (let y = 240; y < 260; y++) expect(["a", "b"]).toContain(nearestHit(probe, y));
    for (let y = 300; y < 340; y++) expect(["b", "c"]).toContain(nearestHit(probe, y));
  });

  it("a tie goes to the block above (the line just left)", () => {
    expect(nearestHit(probe, 250, GAP_REACH, 11)).toBe("a");
  });

  it("far from any line, nothing", () => {
    expect(nearestHit(probe, 380 + GAP_REACH + 10)).toBeNull();
  });

  it("a one-pixel divider is still found by a probe stepping three pixels at a time", () => {
    const hr = { top: 932, bottom: 933 };
    expect(blockCovers(hr, 931)).toBe(true);
    expect(blockCovers(hr, 935)).toBe(true);
    expect(blockCovers(hr, 936)).toBe(false);
    expect(blockCovers({ top: 969, bottom: 999 }, 934)).toBe(false); // the next block does not reach up into the gap
    // A line of text counts exactly its box: two pixels into the next line are the next line's.
    expect(blockCovers({ top: 200, bottom: 240 }, 241)).toBe(false);
    expect(blockCovers({ top: 240, bottom: 280 }, 241)).toBe(true);
  });
});
