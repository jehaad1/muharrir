import { expect, type Locator, type Page, test } from "@playwright/test";
import { tipOf } from "./helpers.ts";

/**
 * EC-DAT-05: the calendar's week starts where the locale says (`Intl.Locale#getWeekInfo`) and its grid mirrors in
 * right-to-left: the first weekday and the first day of each week sit at the start edge, the weekday names follow,
 * and the previous/next arrows swap sides and point the way the days run.
 */

const shots = ".screenshots/calendar-locale";

async function open(page: Page, rtl: boolean, mode: "month" | "week"): Promise<Locator> {
  await page.setViewportSize({ width: 1200, height: 1000 });
  await page.goto(
    `/database.html?view=calendar${mode === "week" ? "&timed" : ""}${rtl ? "&rtl" : ""}`,
  );
  const grid = page.locator(".muharrir-db-cal-grid");
  await expect(grid).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  return grid;
}

/** Left edge and text of every weekday header, in document order. */
async function weekdays(grid: Locator): Promise<{ left: number; right: number; name: string }[]> {
  return grid.locator(".muharrir-db-cal-wd").evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, name: (el.textContent ?? "").trim() };
    }),
  );
}

/** The days of the first full row of the grid: their left edge and day number, in document order. */
async function firstWeek(grid: Locator): Promise<{ left: number; num: string }[]> {
  return grid
    .locator(".muharrir-db-cal-week")
    .first()
    .locator(".muharrir-db-cal-day")
    .evaluateAll((els) =>
      els.map((el) => ({
        left: el.getBoundingClientRect().left,
        num: (el.querySelector(".muharrir-db-cal-num")?.textContent ?? "").trim(),
      })),
    );
}

/** The week start the browser itself knows for a language: 1 = Monday … 7 = Sunday. */
const firstDayOf = (page: Page, lang: string): Promise<number> =>
  page.evaluate((l) => {
    const loc = new Intl.Locale(l) as Intl.Locale & {
      getWeekInfo?: () => { firstDay: number };
      weekInfo?: { firstDay: number };
    };
    return (loc.getWeekInfo?.() ?? loc.weekInfo)?.firstDay ?? 0;
  }, lang);

/** Weekday names of a language in the order a week starting on `first` lists them (1 = Monday). */
const namesFrom = (page: Page, lang: string, first: number): Promise<string[]> =>
  page.evaluate(
    ([l, f]) => {
      const fmt = new Intl.DateTimeFormat(l, { weekday: "short", timeZone: "UTC" });
      // 2026-03-02 is a Monday.
      return Array.from({ length: 7 }, (_, i) =>
        fmt.format(new Date(Date.UTC(2026, 2, 2 + ((Number(f) - 1 + i) % 7)))),
      );
    },
    [lang, first] as const,
  );

for (const mode of ["month", "week"] as const) {
  test(`EC-DAT-05 English calendar (${mode}): the week starts on the locale's first day, left to right`, async ({
    page,
  }) => {
    const grid = await open(page, false, mode);
    const days = await weekdays(grid);
    expect(days).toHaveLength(7);
    // Left to right, in the order the locale lists its week.
    expect(days.map((d) => d.left)).toEqual([...days.map((d) => d.left)].sort((a, b) => a - b));
    const first = await firstDayOf(page, "en");
    expect(first).toBeGreaterThan(0);
    expect(days.map((d) => d.name.toLowerCase())).toEqual(
      (await namesFrom(page, "en", first)).map((n) => n.toLowerCase()),
    );
    const arrows = page.locator(".muharrir-db-cal-nav button");
    expect(await tipOf(page, arrows.nth(0))).toBe("left");
    expect(await tipOf(page, arrows.nth(1))).toBe("right");
    await page.screenshot({ path: `${shots}/calendar-en-light-1200-${mode}.png` });
  });

  test(`EC-DAT-05 Arabic calendar (${mode}): the week starts on the locale's first day, at the right edge, and the arrows swap`, async ({
    page,
  }) => {
    const grid = await open(page, true, mode);
    const days = await weekdays(grid);
    expect(days).toHaveLength(7);
    // Right to left: the first weekday is the rightmost.
    expect(days.map((d) => d.left)).toEqual([...days.map((d) => d.left)].sort((a, b) => b - a));
    const first = await firstDayOf(page, "ar");
    expect(first).toBeGreaterThan(0);
    expect(days.map((d) => d.name)).toEqual(await namesFrom(page, "ar", first));
    // The first day of the first row sits under the first weekday.
    const week = await firstWeek(grid);
    expect(week.map((d) => d.left)).toEqual([...week.map((d) => d.left)].sort((a, b) => b - a));
    // Previous is on the start (right) side of next, and each arrow points the way its day lies.
    const buttons = page.locator(".muharrir-db-cal-nav button");
    const prev = await buttons.nth(0).boundingBox();
    const next = await buttons.nth(1).boundingBox();
    if (!prev || !next) throw new Error("no arrows");
    expect(prev.x).toBeGreaterThan(next.x);
    // Previous lies to the right (earlier days are at the start), so its arrow points right; next points left.
    expect(await tipOf(page, buttons.nth(0))).toBe("right");
    expect(await tipOf(page, buttons.nth(1))).toBe("left");
    await page.screenshot({ path: `${shots}/calendar-ar-light-1200-${mode}.png` });
  });
}

test("EC-DAT-05 the month grid starts its first row on the week's first day: March 2026 begins on a Sunday", async ({
  page,
}) => {
  // Sunday first (English): the 1st opens the row. Saturday first (Arabic): Feb 28 opens it, the 1st is second.
  const en = await firstWeek(await open(page, false, "month"));
  expect((await firstDayOf(page, "en")) === 7 ? en[0]?.num : "").toBe("1");
  const ar = await firstWeek(await open(page, true, "month"));
  expect((await firstDayOf(page, "ar")) === 6 ? [ar[0]?.num, ar[1]?.num] : []).toEqual(["28", "1"]);
});
