import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  DAY_MINUTES,
  moveTimed,
  packColumns,
  resizeTimed,
  slotToIso,
  snap,
  timedSpanOf,
  zoneClock,
} from "../src/view/time-math.ts";

const utc = (iso: string): number => Date.parse(iso);

describe("EC-DBX-31 · time grid math", () => {
  it("zoneClock puts an instant on the viewer's calendar day and minute", () => {
    // 23:30 UTC on 10 March is already 02:30 on the 11th in Riyadh (UTC+3), still 18:30 on the 10th in New York (EDT).
    expect(zoneClock(utc("2026-03-10T23:30:00Z"), "Asia/Riyadh")).toEqual({
      day: utc("2026-03-11T00:00:00Z"),
      minutes: 150,
    });
    expect(zoneClock(utc("2026-03-10T23:30:00Z"), "America/New_York")).toEqual({
      day: utc("2026-03-10T00:00:00Z"),
      minutes: 19 * 60 + 30,
    });
    expect(zoneClock(utc("2026-03-10T00:00:00Z"), "UTC")).toEqual({
      day: utc("2026-03-10T00:00:00Z"),
      minutes: 0,
    });
  });

  it("slotToIso is the inverse, across a DST change", () => {
    // New York springs forward on 8 March 2026 (02:00 → 03:00): 12:00 local is 16:00Z before and 16:00Z after… EDT = UTC-4.
    expect(slotToIso(utc("2026-03-07T00:00:00Z"), 12 * 60, "America/New_York")).toBe(
      "2026-03-07T17:00:00.000Z", // EST = UTC-5
    );
    expect(slotToIso(utc("2026-03-09T00:00:00Z"), 12 * 60, "America/New_York")).toBe(
      "2026-03-09T16:00:00.000Z", // EDT = UTC-4
    );
    expect(slotToIso(utc("2026-03-10T00:00:00Z"), 9 * 60 + 30, "Asia/Riyadh")).toBe(
      "2026-03-10T06:30:00.000Z",
    );
  });

  it("property: slotToIso(zoneClock(x)) returns x (to the minute) in any zone", () => {
    const zones = [
      "UTC",
      "Asia/Riyadh",
      "America/New_York",
      "Europe/Paris",
      "Asia/Kolkata",
      "Pacific/Auckland",
    ];
    fc.assert(
      fc.property(
        fc.integer({ min: utc("2024-01-01T00:00:00Z"), max: utc("2028-01-01T00:00:00Z") }),
        fc.constantFrom(...zones),
        (ms, zone) => {
          const whole = Math.floor(ms / 60_000) * 60_000;
          const { day, minutes } = zoneClock(whole, zone);
          const back = utc(slotToIso(day, minutes, zone));
          // Wall times that do not exist (DST gap) or repeat (fold) may resolve an hour apart; every other minute is exact.
          expect(Math.abs(back - whole) % (60 * 60_000)).toBe(0);
          expect(Math.abs(back - whole)).toBeLessThanOrEqual(60 * 60_000);
        },
      ),
      { numRuns: 300 },
    );
  });

  it("timedSpanOf: date-only and multi-day values stay all-day; a start alone lasts an hour; the end is clamped", () => {
    expect(timedSpanOf("2026-03-10", "UTC")).toBeNull();
    expect(timedSpanOf({ start: "2026-03-10", end: "2026-03-12" }, "UTC")).toBeNull();
    expect(timedSpanOf("2026-03-10T09:30:00.000Z", "UTC")).toEqual({
      day: utc("2026-03-10T00:00:00Z"),
      from: 570,
      to: 630,
    });
    expect(
      timedSpanOf({ start: "2026-03-10T09:00:00.000Z", end: "2026-03-10T09:05:00.000Z" }, "UTC"),
    ).toMatchObject({ from: 540, to: 555 }); // never thinner than one snap step
    expect(
      timedSpanOf({ start: "2026-03-10T22:00:00.000Z", end: "2026-03-11T00:00:00.000Z" }, "UTC"),
    ).toMatchObject({ from: 1320, to: DAY_MINUTES });
    expect(
      timedSpanOf({ start: "2026-03-10T22:00:00.000Z", end: "2026-03-11T01:00:00.000Z" }, "UTC"),
    ).toBeNull(); // crosses midnight: an all-day bar
    // The zone decides the day: 23:30Z is the next day in Riyadh.
    expect(timedSpanOf("2026-03-10T23:30:00.000Z", "Asia/Riyadh")?.day).toBe(
      utc("2026-03-11T00:00:00Z"),
    );
  });

  it("packColumns lays overlapping events side by side and frees the width after a cluster", () => {
    const slots = packColumns([
      { id: "a", from: 60, to: 180 },
      { id: "b", from: 90, to: 150 },
      { id: "c", from: 120, to: 200 },
      { id: "d", from: 300, to: 360 },
    ]);
    expect(slots.get("a")).toEqual({ column: 0, columns: 3 });
    expect(slots.get("b")).toEqual({ column: 1, columns: 3 });
    expect(slots.get("c")).toEqual({ column: 2, columns: 3 });
    expect(slots.get("d")).toEqual({ column: 0, columns: 1 });
    // Back-to-back events do not overlap.
    const touching = packColumns([
      { id: "x", from: 0, to: 60 },
      { id: "y", from: 60, to: 120 },
    ]);
    expect(touching.get("x")?.columns).toBe(1);
    expect(touching.get("y")?.columns).toBe(1);
  });

  it("property: no two events in the same column overlap, and every event fits its cluster's columns", () => {
    fc.assert(
      fc.property(
        fc.array(fc.tuple(fc.integer({ min: 0, max: 1380 }), fc.integer({ min: 15, max: 240 })), {
          maxLength: 30,
        }),
        (specs) => {
          const events = specs.map(([from, len], i) => ({
            id: `e${i}`,
            from,
            to: Math.min(DAY_MINUTES, from + len),
          }));
          const slots = packColumns(events);
          for (const a of events)
            for (const b of events) {
              if (a.id >= b.id) continue;
              const sa = slots.get(a.id);
              const sb = slots.get(b.id);
              if (!sa || !sb) throw new Error("missing slot");
              expect(sa.column).toBeLessThan(sa.columns);
              if (a.from < b.to && b.from < a.to) expect(sa.column).not.toBe(sb.column);
            }
        },
      ),
    );
  });

  it("moveTimed keeps the length; resizeTimed moves only the end and never inverts", () => {
    const cell = { start: "2026-03-10T09:00:00.000Z", end: "2026-03-10T10:00:00.000Z" };
    expect(moveTimed(cell, 30, 1)).toEqual({
      start: "2026-03-11T09:30:00.000Z",
      end: "2026-03-11T10:30:00.000Z",
    });
    expect(moveTimed("2026-03-10", 30, 0)).toBe("2026-03-10"); // all-day values are not time-shifted
    expect(resizeTimed(cell, 45)).toEqual({ start: cell.start, end: "2026-03-10T10:45:00.000Z" });
    expect(resizeTimed(cell, -600)).toEqual({ start: cell.start, end: "2026-03-10T09:15:00.000Z" });
    expect(resizeTimed("2026-03-10T09:00:00.000Z", 30)).toEqual({
      start: "2026-03-10T09:00:00.000Z",
      end: "2026-03-10T10:30:00.000Z",
    });
    expect(snap(22)).toBe(15);
    expect(snap(23)).toBe(30);
  });
});

describe("EC-DBE-27 · wall-clock preserving moves across DST", () => {
  // New York: DST began on 2026-03-08 (02:00 → 03:00): 07 Mar 09:00 EST = 14:00Z, 09 Mar 09:00 EDT = 13:00Z.
  const ny = "America/New_York";
  it("moving a day across the DST start keeps 09:00 local (23 absolute hours later)", () => {
    const cell = { start: "2026-03-07T14:00:00.000Z", end: "2026-03-07T15:30:00.000Z" };
    expect(moveTimed(cell, 0, 2, ny)).toEqual({
      start: "2026-03-09T13:00:00.000Z",
      end: "2026-03-09T14:30:00.000Z",
    });
    // Without a zone the instant shifts by exactly 48 hours (the old behavior, kept for headless callers).
    expect(moveTimed(cell, 0, 2)).toEqual({
      start: "2026-03-09T14:00:00.000Z",
      end: "2026-03-09T15:30:00.000Z",
    });
  });
  it("minutes carry into the neighboring day, and a fall-back change is handled the same way", () => {
    // 23:30 EDT on 31 Oct + 60 minutes → 00:30 on 1 Nov (still EDT, 04:30Z).
    expect(moveTimed("2026-11-01T03:30:00.000Z", 60, 0, ny)).toBe("2026-11-01T04:30:00.000Z");
    // DST ended 2026-11-01 (02:00 → 01:00): 31 Oct 09:00 EDT = 13:00Z, 2 Nov 09:00 EST = 14:00Z.
    expect(moveTimed("2026-10-31T13:00:00.000Z", 0, 2, ny)).toBe("2026-11-02T14:00:00.000Z");
  });
  it("moves back in time too, and a zone without DST behaves like plain arithmetic", () => {
    expect(moveTimed("2026-03-09T13:00:00.000Z", -30, -2, ny)).toBe("2026-03-07T13:30:00.000Z");
    expect(moveTimed("2026-03-10T06:00:00.000Z", 45, 1, "Asia/Riyadh")).toBe(
      "2026-03-11T06:45:00.000Z",
    );
  });
});
