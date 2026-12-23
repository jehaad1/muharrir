import { describe, expect, it } from "vitest";
import { dayRangeCell, timeRangeCell } from "../src/view/range-create.ts";

const d = (day: number): number => Date.UTC(2026, 2, day);

describe("EC-DBX-41 · cells created by dragging across days or hours", () => {
  it("one day is a plain date; several days are an inclusive range in either direction", () => {
    expect(dayRangeCell(d(10), d(10))).toBe("2026-03-10");
    expect(dayRangeCell(d(10), d(12))).toEqual({ start: "2026-03-10", end: "2026-03-12" });
    expect(dayRangeCell(d(12), d(10))).toEqual({ start: "2026-03-10", end: "2026-03-12" });
  });
  it("hours snap to the grid, order does not matter and the span is at least one slot", () => {
    expect(timeRangeCell(d(10), 600, 540, "UTC")).toEqual({
      start: "2026-03-10T09:00:00.000Z",
      end: "2026-03-10T10:00:00.000Z",
    });
    expect(timeRangeCell(d(10), 602, 604, "UTC")).toEqual({
      start: "2026-03-10T10:00:00.000Z",
      end: "2026-03-10T10:15:00.000Z",
    });
  });
  it("stays inside the day, also at midnight", () => {
    expect(timeRangeCell(d(10), 1430, 1500, "UTC")).toEqual({
      start: "2026-03-10T23:45:00.000Z",
      end: "2026-03-11T00:00:00.000Z",
    });
    expect(timeRangeCell(d(10), 0, 0, "UTC")).toEqual({
      start: "2026-03-10T00:00:00.000Z",
      end: "2026-03-10T00:15:00.000Z",
    });
  });
  it("instants resolve in the viewer's zone", () => {
    expect(timeRangeCell(d(10), 540, 600, "Asia/Riyadh")).toEqual({
      start: "2026-03-10T06:00:00.000Z",
      end: "2026-03-10T07:00:00.000Z",
    });
  });
});
