import { describe, expect, it } from "vitest";
import { coverMinutes } from "../src/view/cover.ts";

describe("EC-DAT-06 which part of a cascaded event stays uncovered", () => {
  const a = { from: 540, to: 630, column: 0 };
  const b = { from: 570, to: 645, column: 1 };
  const c = { from: 600, to: 660, column: 2 };
  it("is the gap to the first later event on top", () => {
    expect(coverMinutes(a, [a, b, c])).toBe(30);
    expect(coverMinutes(b, [a, b, c])).toBe(30);
    expect(coverMinutes(c, [a, b, c])).toBeNull();
  });
  it("is zero when a later card starts together with it, and null when nothing overlaps", () => {
    expect(coverMinutes(a, [a, { ...b, from: 540 }])).toBe(0);
    expect(coverMinutes(a, [a, { from: 700, to: 760, column: 1 }])).toBeNull();
  });
});
