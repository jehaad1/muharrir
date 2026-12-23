import { describe, expect, it } from "vitest";
import { weekendStart } from "../src/features/due/days.ts";
import { quickDays } from "../src/features/due/quick.ts";

/**
 * The date popover's tiles for every weekday × week start (Sunday, Monday, Saturday) × weekend start (Saturday for a
 * Monday to Friday week, Friday for a Sunday to Thursday week). Each case: [today's weekday, week start, weekend start,
 * [Weekend, Next week] in days from today]; the tiles always come Today, Tomorrow, Weekend, Next week.
 * Today is always 0 and Tomorrow 1. `docs/internals/due-dates.md` holds the same table.
 */
// module-state-ok: immutable case table
const CASES: readonly (readonly [number, number, number, readonly [number, number]])[] = [
  [0, 0, 6, [6, 7]], // Sun · week Sun · weekend Sat
  [1, 0, 6, [5, 6]], // Mon · week Sun · weekend Sat
  [2, 0, 6, [4, 5]], // Tue · week Sun · weekend Sat
  [3, 0, 6, [3, 4]], // Wed · week Sun · weekend Sat
  [4, 0, 6, [2, 3]], // Thu · week Sun · weekend Sat
  [5, 0, 6, [2, 3]], // Fri · week Sun · weekend Sat
  [6, 0, 6, [7, 2]], // Sat · week Sun · weekend Sat
  [0, 1, 6, [6, 2]], // Sun · week Mon · weekend Sat
  [1, 1, 6, [5, 7]], // Mon · week Mon · weekend Sat
  [2, 1, 6, [4, 6]], // Tue · week Mon · weekend Sat
  [3, 1, 6, [3, 5]], // Wed · week Mon · weekend Sat
  [4, 1, 6, [2, 4]], // Thu · week Mon · weekend Sat
  [5, 1, 6, [2, 3]], // Fri · week Mon · weekend Sat
  [6, 1, 6, [7, 2]], // Sat · week Mon · weekend Sat
  [0, 6, 6, [6, 7]], // Sun · week Sat · weekend Sat
  [1, 6, 6, [5, 6]], // Mon · week Sat · weekend Sat
  [2, 6, 6, [4, 5]], // Tue · week Sat · weekend Sat
  [3, 6, 6, [3, 4]], // Wed · week Sat · weekend Sat
  [4, 6, 6, [2, 3]], // Thu · week Sat · weekend Sat
  [5, 6, 6, [2, 3]], // Fri · week Sat · weekend Sat
  [6, 6, 6, [7, 8]], // Sat · week Sat · weekend Sat
  [0, 0, 5, [5, 7]], // Sun · week Sun · weekend Fri
  [1, 0, 5, [4, 6]], // Mon · week Sun · weekend Fri
  [2, 0, 5, [3, 5]], // Tue · week Sun · weekend Fri
  [3, 0, 5, [2, 4]], // Wed · week Sun · weekend Fri
  [4, 0, 5, [2, 3]], // Thu · week Sun · weekend Fri
  [5, 0, 5, [7, 2]], // Fri · week Sun · weekend Fri
  [6, 0, 5, [6, 2]], // Sat · week Sun · weekend Fri
  [0, 1, 5, [5, 2]], // Sun · week Mon · weekend Fri
  [1, 1, 5, [4, 7]], // Mon · week Mon · weekend Fri
  [2, 1, 5, [3, 6]], // Tue · week Mon · weekend Fri
  [3, 1, 5, [2, 5]], // Wed · week Mon · weekend Fri
  [4, 1, 5, [2, 4]], // Thu · week Mon · weekend Fri
  [5, 1, 5, [7, 3]], // Fri · week Mon · weekend Fri
  [6, 1, 5, [6, 2]], // Sat · week Mon · weekend Fri
  [0, 6, 5, [5, 6]], // Sun · week Sat · weekend Fri
  [1, 6, 5, [4, 5]], // Mon · week Sat · weekend Fri
  [2, 6, 5, [3, 4]], // Tue · week Sat · weekend Fri
  [3, 6, 5, [2, 3]], // Wed · week Sat · weekend Fri
  [4, 6, 5, [2, 3]], // Thu · week Sat · weekend Fri
  [5, 6, 5, [7, 2]], // Fri · week Sat · weekend Fri
  [6, 6, 5, [6, 7]], // Sat · week Sat · weekend Fri
];

const offset = (date: Date, from: Date): number =>
  Math.round((date.getTime() - from.getTime()) / 864e5);

describe("EC-DUE-20 · the popover's tiles land on four different days, in a fixed order", () => {
  it.each(CASES)(
    "EC-DUE-20 weekday %i, week from %i, weekend from %i",
    (wd, ws, we, [weekend, next]) => {
      const today = new Date(2026, 11, 6 + wd); // the week of Sunday, December 6, 2026
      const q = quickDays(new Date(2026, 11, 6 + wd, 15, 30), ws, we);
      const at = (id: string): number => offset(q.find((x) => x.id === id)?.date ?? today, today);
      expect([at("today"), at("tomorrow"), at("weekend"), at("nextWeek")]).toEqual([
        0,
        1,
        weekend,
        next,
      ]);
      expect(q.map((x) => x.id)).toEqual(["today", "tomorrow", "weekend", "nextWeek"]);
    },
  );

  it("EC-DUE-20 every case: distinct days, each tile inside its own span", () => {
    expect(CASES).toHaveLength(42);
    for (const [wd, ws, we] of CASES) {
      const q = quickDays(new Date(2026, 11, 6 + wd), ws, we);
      expect(new Set(q.map((x) => x.date.getTime())).size).toBe(4);
      const day = (id: string): number => q.find((x) => x.id === id)?.date.getDay() ?? -1;
      // A collision moves a tile one day on: the weekend stays in its two days, next week in its first three.
      expect((day("weekend") - we + 7) % 7).toBeLessThanOrEqual(1);
      expect((day("nextWeek") - ws + 7) % 7).toBeLessThanOrEqual(2);
    }
  });

  it("EC-DUE-20 Saturday, week from Sunday: Next week moves to Monday, the tile keeps its place", () => {
    const q = quickDays(new Date(2026, 11, 5), 0, 6).map((x) => `${x.id} ${x.date.getDate()}`);
    expect(q).toEqual(["today 5", "tomorrow 6", "weekend 12", "nextWeek 7"]);
  });

  it("EC-DUE-20 Friday, weekend from Saturday: Weekend is Sunday, Next week moves to Monday", () => {
    const q = quickDays(new Date(2026, 11, 4), 0, 6).map((x) => `${x.id} ${x.date.getDate()}`);
    expect(q).toEqual(["today 4", "tomorrow 5", "weekend 6", "nextWeek 7"]);
  });

  it("EC-DUE-20 the weekend starts on the first rest day after a working day", () => {
    expect(weekendStart([1, 2, 3, 4, 5])).toBe(6);
    expect(weekendStart([0, 1, 2, 3, 4])).toBe(5);
    expect(weekendStart([0, 1, 2, 3, 4, 5, 6])).toBe(6);
  });
});
