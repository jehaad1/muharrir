import { describe, expect, it } from "vitest";
import {
  calendarFor,
  DAY,
  dayStart,
  isoDay,
  layoutWeek,
  monthBounds,
  monthGrid,
  overflowOf,
  partsOf,
  resizeDateCell,
  shiftDateCell,
  shiftMonth,
  spanOfCell,
  startOfWeek,
  weekdayOf,
  weekStartFor,
} from "../src/view/calendar-math.ts";

const d = (iso: string): number => Date.parse(`${iso}T00:00:00Z`);

describe("EC-DBX-19 · calendar math (Gregorian and Hijri)", () => {
  it("month bounds and shifting, including leap February and year boundaries", () => {
    expect(monthBounds(d("2026-03-10"), "gregory")).toMatchObject({
      first: d("2026-03-01"),
      length: 31,
    });
    expect(monthBounds(d("2024-02-10"), "gregory").length).toBe(29);
    expect(monthBounds(d("2026-02-10"), "gregory").length).toBe(28);
    expect(isoDay(shiftMonth(d("2026-01-15"), "gregory", -1))).toBe("2025-12-01");
    expect(isoDay(shiftMonth(d("2026-12-31"), "gregory", 1))).toBe("2027-01-01");
  });
  it("the month grid is whole weeks, starts on the configured weekday and marks days outside the month", () => {
    const sun = monthGrid(d("2026-03-10"), "gregory", 7);
    expect(sun.every((w) => w.length === 7)).toBe(true);
    expect(weekdayOf(sun[0]?.[0]?.ms ?? 0)).toBe(7);
    expect(isoDay(sun[0]?.[0]?.ms ?? 0)).toBe("2026-03-01");
    const mon = monthGrid(d("2026-03-10"), "gregory", 1);
    expect(isoDay(mon[0]?.[0]?.ms ?? 0)).toBe("2026-02-23");
    expect(mon[0]?.[0]?.inMonth).toBe(false);
    expect(mon.flat().filter((x) => x.inMonth)).toHaveLength(31);
    const sat = monthGrid(d("2026-03-10"), "gregory", 6);
    expect(weekdayOf(sat[0]?.[0]?.ms ?? 0)).toBe(6);
  });
  it("a month grid never has more than 6 weeks and always covers every day exactly once", () => {
    for (let m = 0; m < 48; m++) {
      const anchor = Date.UTC(2025, m, 15);
      for (const ws of [1, 6, 7]) {
        const g = monthGrid(anchor, "gregory", ws).flat();
        expect(g.length).toBeLessThanOrEqual(42);
        expect(new Set(g.map((x) => x.ms)).size).toBe(g.length);
        expect(g.filter((x) => x.inMonth).length).toBe(monthBounds(anchor, "gregory").length);
      }
    }
  }, 30_000);
  it("Hijri (Umm al-Qura) months are 29–30 days and tile the timeline", () => {
    const a = d("2026-03-10");
    const b = monthBounds(a, "islamic-umalqura");
    expect([29, 30]).toContain(b.length);
    expect(partsOf(b.first, "islamic-umalqura").day).toBe(1);
    const next = shiftMonth(a, "islamic-umalqura", 1);
    expect(partsOf(next, "islamic-umalqura").day).toBe(1);
    expect(next).toBe(b.first + b.length * DAY);
    expect(shiftMonth(next, "islamic-umalqura", -1)).toBe(b.first);
    const grid = monthGrid(a, "islamic-umalqura", 6);
    expect(grid.flat().filter((x) => x.inMonth)).toHaveLength(b.length);
    expect(grid.flat().find((x) => x.inMonth)?.day).toBe(1);
  });
  it("week start: explicit override, regional defaults, startOfWeek arithmetic", () => {
    expect(weekStartFor("en", 3)).toBe(3);
    expect(weekStartFor("ar-SA")).toBe(7); // Intl may say Sunday for ar-SA; the fallback is Saturday for plain ar
    expect([6, 7, 1]).toContain(weekStartFor("ar"));
    expect(isoDay(startOfWeek(d("2026-03-11"), 1))).toBe("2026-03-09");
    expect(isoDay(startOfWeek(d("2026-03-08"), 1))).toBe("2026-03-02");
    expect(calendarFor("islamic-umalqura")).toBe("islamic-umalqura");
    expect(calendarFor("bogus")).toBe("gregory");
  });
});

describe("EC-DBX-20 · calendar event layout", () => {
  const mon = d("2026-03-09");
  const ev = (id: string, a: string, b = a) => ({ id, start: d(a), end: d(b) });
  it("multi-day events keep one lane; clipping marks open ends", () => {
    const seg = layoutWeek(
      [
        ev("a", "2026-03-10", "2026-03-12"),
        ev("b", "2026-03-11"),
        ev("c", "2026-03-06", "2026-03-10"),
      ],
      mon,
    );
    const by = Object.fromEntries(seg.map((s) => [s.event.id, s]));
    expect(by["a"]).toMatchObject({ startCol: 1, endCol: 3, openStart: false, openEnd: false });
    expect(by["c"]).toMatchObject({ startCol: 0, endCol: 1, openStart: true });
    expect(by["b"]?.lane).not.toBe(by["a"]?.lane);
    expect(layoutWeek([ev("x", "2026-03-20")], mon)).toEqual([]);
  });
  it("lanes never overlap on any column (property)", () => {
    for (let n = 0; n < 200; n++) {
      const events = Array.from({ length: 12 }, (_, i) => {
        const s = Math.floor(Math.random() * 9) - 1;
        return {
          id: `e${i}`,
          start: mon + s * DAY,
          end: mon + (s + Math.floor(Math.random() * 5)) * DAY,
        };
      });
      const seg = layoutWeek(events, mon);
      for (const x of seg)
        for (const y of seg)
          if (x !== y && x.lane === y.lane)
            expect(x.endCol < y.startCol || y.endCol < x.startCol).toBe(true);
    }
  });
  it("overflow lists the hidden events per day", () => {
    const events = Array.from({ length: 5 }, (_, i) => ev(`e${i}`, "2026-03-10"));
    const seg = layoutWeek(events, mon);
    const over = overflowOf(seg, 3);
    expect(over[1]).toHaveLength(2);
    expect(over[0]).toHaveLength(0);
  });
});

describe("EC-DBX-21 · rescheduling date cells", () => {
  it("shifts date-only, datetime and range values; keeps time of day and duration", () => {
    expect(shiftDateCell("2026-03-31", 1)).toBe("2026-04-01");
    expect(shiftDateCell("2026-03-10T09:30:00.000Z", 2)).toBe("2026-03-12T09:30:00.000Z");
    expect(shiftDateCell({ start: "2026-03-10", end: "2026-03-12" }, -3)).toEqual({
      start: "2026-03-07",
      end: "2026-03-09",
    });
    expect(shiftDateCell("x", 3)).toBe("x");
    expect(shiftDateCell(null, 3)).toBeNull();
  });
  it("resize moves one end and never inverts the range", () => {
    expect(resizeDateCell({ start: "2026-03-10", end: "2026-03-12" }, 3, "end")).toEqual({
      start: "2026-03-10",
      end: "2026-03-15",
    });
    expect(resizeDateCell({ start: "2026-03-10", end: "2026-03-12" }, -5, "end")).toBe(
      "2026-03-10",
    );
    expect(resizeDateCell("2026-03-10", 2, "end")).toEqual({
      start: "2026-03-10",
      end: "2026-03-12",
    });
    expect(resizeDateCell({ start: "2026-03-10", end: "2026-03-12" }, 9, "start")).toBe(
      "2026-03-12",
    );
  });
  it("span of a cell", () => {
    expect(spanOfCell("2026-03-10T23:59:00Z")).toEqual({
      start: d("2026-03-10"),
      end: d("2026-03-10"),
    });
    expect(spanOfCell({ start: "2026-03-10", end: "2026-03-12" })).toEqual({
      start: d("2026-03-10"),
      end: d("2026-03-12"),
    });
    expect(spanOfCell("nope")).toBeNull();
    expect(dayStart(d("2026-03-10") + 5 * 3600_000)).toBe(d("2026-03-10"));
  });
});
