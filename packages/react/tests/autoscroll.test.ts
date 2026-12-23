// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { autoscrollStep } from "../src/index.ts";

/** A window of 1,000 px that remembers how far it was scrolled. */
const page = () => {
  const moves: number[] = [];
  const win = { innerHeight: 1000, scrollBy: (_x: number, y: number) => void moves.push(y) };
  return { win: win as unknown as Window, moves };
};

describe("a drag that scrolls the page", () => {
  it("scrolls faster the nearer the pointer is to the edge, and not in the middle", () => {
    const { win, moves } = page();
    expect(autoscrollStep(null, win, 500, 16)).toBe(false);
    autoscrollStep(null, win, 940, 16);
    autoscrollStep(null, win, 990, 16);
    autoscrollStep(null, win, 10, 16);
    expect(moves).toHaveLength(3);
    expect(moves[0]).toBeGreaterThan(0);
    expect(moves[1]).toBeGreaterThan(moves[0] ?? 0);
    expect(moves[2]).toBeLessThan(0);
  });

  it("pressed near an edge, it stays until the pointer heads for that edge", () => {
    const { win, moves } = page();
    expect(autoscrollStep(null, win, 936, 16, 1000, 936)).toBe(true);
    autoscrollStep(null, win, 925, 16, 1000, 936); // upward, still near the bottom
    autoscrollStep(null, win, 60, 16, 1000, 50); // downward, still near the top
    expect(moves).toEqual([]);
    autoscrollStep(null, win, 950, 16, 1000, 936);
    autoscrollStep(null, win, 40, 16, 1000, 50);
    expect(moves[0]).toBeGreaterThan(0);
    expect(moves[1]).toBeLessThan(0);
  });

  it("does not leap after a slow frame", () => {
    const { win, moves } = page();
    autoscrollStep(null, win, 1000, 2000);
    expect(moves[0]).toBeLessThanOrEqual(60);
  });
});
