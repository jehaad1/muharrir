import { describe, expect, it } from "vitest";
import { startOfWeek } from "../src/view/calendar-math.ts";
import { weekRangeLabel } from "../src/view/week-label.ts";

const day = (m: number, d: number, y = 2026): number => Date.UTC(y, m - 1, d);
const DAY = 86_400_000;
/** The heading the view builds for the week around `anchor`, from the week's first day to its seventh. */
const heading = (anchor: number, weekStart: number, locale: string, to: string): string => {
  const first = startOfWeek(anchor, weekStart);
  return weekRangeLabel(first, first + 6 * DAY, locale, "gregory", to);
};

describe("EC-DAT-05 the week heading covers exactly the displayed week, without a dash", () => {
  it("Sunday start (English): Wed Mar 11 2026 shows Mar 8 to 14", () => {
    expect(heading(day(3, 11), 7, "en", "to")).toBe("Mar 8 to 14, 2026");
  });

  it("Saturday start (Arabic): the same day shows Sat Mar 7 to Fri Mar 13", () => {
    const text = heading(day(3, 11), 6, "ar", "إلى");
    expect(text).toContain(" إلى ");
    expect(text).toMatch(/[7٧]/);
    expect(text).toMatch(/13|١٣/);
    expect(text).not.toMatch(/[‒-―-]/);
  });

  it("Monday start keeps the anchor's own week: Mon Mar 9 to Sun Mar 15", () => {
    expect(heading(day(3, 11), 1, "en", "to")).toBe("Mar 9 to 15, 2026");
  });

  it("a week across months or years names both ends and still has no dash", () => {
    expect(heading(day(3, 31), 7, "en", "to")).toBe("Mar 29 to Apr 4, 2026");
    expect(heading(day(12, 30), 7, "en", "to")).toBe("Dec 27, 2026 to Jan 2, 2027");
    for (const locale of ["en", "ar", "fr", "de"])
      expect(heading(day(12, 30), 6, locale, "to")).not.toMatch(/[‒-―-]/);
  });
});
