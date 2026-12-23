import { expect, type Locator, type Page, test } from "@playwright/test";

/**
 * The calendar's header and week grid (EC-DAT-05, EC-DBE-22): the header keeps one row in every view and language, the
 * week heading names exactly the displayed week with no dash, its two pickers are the editor's own menus, and events
 * that overlap cascade (a later one on top, a step along) with a one-line ellipsized title, never broken inside a word.
 */

const shots = ".screenshots/calendar-week";
type Mode = "month" | "week" | "day";

async function open(
  page: Page,
  o: { rtl: boolean; width: number; crowd?: boolean },
): Promise<void> {
  await page.setViewportSize({ width: o.width, height: 1000 });
  await page.goto(
    `/database.html?timed&view=calendar${o.crowd ? "&crowd" : ""}${o.rtl ? "&rtl" : ""}`,
  );
  await expect(page.locator(".muharrir-db-tg")).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

const mode = (page: Page, m: Mode): Locator =>
  page.locator(".muharrir-db-segment button").nth(["month", "week", "day"].indexOf(m));

const event = (page: Page, name: string): Locator =>
  page.locator(".muharrir-db-tg-event", { hasText: name });

/** Vertical center of each part of the header: all on one row when they line up. */
const headRow = (page: Page): Promise<{ tops: number[]; height: number }> =>
  page.locator(".muharrir-db-cal-head").evaluate((head) => ({
    tops: [...head.children].map((c) => {
      const r = c.getBoundingClientRect();
      return r.top + r.height / 2;
    }),
    height: head.getBoundingClientRect().height,
  }));

for (const rtl of [false, true]) {
  for (const width of [1200, 900]) {
    test(`EC-DAT-05 the header stays on one row in every view (${rtl ? "ar" : "en"}, ${width}px)`, async ({
      page,
    }) => {
      await open(page, { rtl, width });
      const clip = async (name: string): Promise<void> => {
        const box = await page.locator(".muharrir-db-calendar").boundingBox();
        if (!box) throw new Error("no calendar");
        await page.screenshot({
          path: `${shots}/calendar-head-${rtl ? "ar" : "en"}-light-${width}-${name}.png`,
          clip: { x: box.x, y: box.y, width: box.width, height: 240 },
        });
      };
      let height = 0;
      for (const m of ["month", "week", "day"] as const) {
        await mode(page, m).click();
        await expect(mode(page, m)).toHaveAttribute("aria-pressed", "true");
        const row = await headRow(page);
        expect(
          Math.max(...row.tops) - Math.min(...row.tops),
          `${m}: parts of the header share a row`,
        ).toBeLessThan(4);
        // The same height in every view: switching views never makes the page jump.
        if (height) expect(Math.abs(row.height - height)).toBeLessThan(1);
        height = row.height;
        await clip(m);
      }
    });
  }
}

/** The calendar box itself at `width`, whatever the page around it allows. */
async function narrow(page: Page, width: number): Promise<void> {
  await page.addStyleTag({
    content: `.pg-main, .pg-doc, .muharrir-prose { max-inline-size: none !important; }
      .muharrir-database { contain: none !important; }
      .muharrir-db-calendar { inline-size: ${width}px !important; max-inline-size: ${width}px !important; }`,
  });
  await expect
    .poll(async () =>
      Math.round((await page.locator(".muharrir-db-calendar").boundingBox())?.width ?? 0),
    )
    .toBe(width);
}

for (const rtl of [false, true]) {
  for (const width of [560, 720, 900]) {
    test(`EC-DAT-05 the header stays one row when the calendar itself is ${width}px wide (${rtl ? "ar" : "en"})`, async ({
      page,
    }) => {
      await open(page, { rtl, width: 1200 });
      await narrow(page, width);
      for (const m of ["week", "day"] as const) {
        await mode(page, m).click();
        await expect(mode(page, m)).toHaveAttribute("aria-pressed", "true");
        const row = await headRow(page);
        expect(
          Math.max(...row.tops) - Math.min(...row.tops),
          `${m} at ${width}: parts of the header share a row`,
        ).toBeLessThan(4);
        // Nothing wraps or is clipped: every part stays inside the header, the title is one line.
        const fit = await page.locator(".muharrir-db-cal-head").evaluate((head) => {
          const box = head.getBoundingClientRect();
          const title = head.querySelector(".muharrir-db-cal-title");
          const line = title ? Number.parseFloat(getComputedStyle(title).lineHeight) || 22 : 22;
          return {
            inside: [...head.children].every((c) => {
              const r = c.getBoundingClientRect();
              return r.left >= box.left - 1 && r.right <= box.right + 1;
            }),
            scrolls: head.scrollWidth > head.clientWidth + 1,
            titleHeight: title?.getBoundingClientRect().height ?? 0,
            line,
            cut: title ? title.scrollWidth > title.clientWidth : false,
          };
        });
        expect(fit.inside, `${m} at ${width}: parts stay inside the header`).toBe(true);
        expect(fit.scrolls).toBe(false);
        expect(fit.titleHeight).toBeLessThan(fit.line * 1.5);
        const box = await page.locator(".muharrir-db-calendar").boundingBox();
        if (!box) throw new Error("no calendar");
        await page.screenshot({
          path: `${shots}/calendar-head-${rtl ? "ar" : "en"}-light-box${width}-${m}.png`,
          clip: { x: box.x, y: box.y, width: box.width, height: 200 },
        });
      }
    });
  }
}

test("EC-DAT-05 the week heading covers exactly the displayed week, from its first day to its seventh, with no dash", async ({
  page,
}) => {
  await open(page, { rtl: false, width: 1200 });
  const days = (): Promise<string[]> =>
    page
      .locator(".muharrir-db-tg-col")
      .evaluateAll((els) => els.map((e) => e.getAttribute("aria-label") ?? ""));
  // English weeks start on Sunday: Mar 8 to Sat Mar 14 around the fixture's Mar 10.
  const en = await days();
  expect(en[0]).toContain("Mar 8");
  expect(en[6]).toContain("Mar 14");
  await expect(page.locator(".muharrir-db-cal-title")).toHaveText("Mar 8 to 14, 2026");
  // Stepping a week moves the heading with the grid.
  await page.locator(".muharrir-db-cal-nav button").nth(1).click();
  await expect(page.locator(".muharrir-db-cal-title")).toHaveText("Mar 15 to 21, 2026");
  expect((await days())[0]).toContain("Mar 15");

  await open(page, { rtl: true, width: 1200 });
  const ar = await days();
  const title = (await page.locator(".muharrir-db-cal-title").textContent()) ?? "";
  // Saturday first: Mar 7 to Fri Mar 13. The heading names those two days, joined by a word, never a dash.
  const num = (n: number): Promise<string> =>
    page.evaluate(
      (d) =>
        new Intl.DateTimeFormat("ar", { day: "numeric", timeZone: "UTC" }).format(
          Date.UTC(2026, 2, d),
        ),
      n,
    );
  expect(ar).toHaveLength(7);
  expect(title.startsWith(await num(7))).toBe(true);
  expect(title).toContain(` إلى ${await num(13)}`);
  expect(title).not.toMatch(/[\u2012-\u2015-]/);
});

test("EC-DAT-05 the field and calendar-system pickers are the editor's own menus, not browser selects", async ({
  page,
}) => {
  await open(page, { rtl: false, width: 1200 });
  await expect(page.locator(".muharrir-db-cal-head select")).toHaveCount(0);
  const picker = page.locator(".muharrir-db-cal-pick").nth(1);
  await expect(picker).toContainText("Gregorian");
  await picker.click();
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  await expect(menu.getByRole("menuitemradio", { name: "Gregorian" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await menu.getByRole("menuitemradio", { name: "Persian" }).click();
  await expect(menu).toHaveCount(0);
  await expect(picker).toContainText("Persian");
  await expect(picker).toBeFocused();
  // Escape closes it and gives focus back.
  await picker.click();
  await expect(menu).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(picker).toBeFocused();
});

for (const rtl of [false, true]) {
  for (const width of [1200, 1000]) {
    test(`EC-DBE-22 three overlapping events cascade, stay wide, and keep one-line titles (${rtl ? "ar" : "en"}, ${width}px)`, async ({
      page,
    }) => {
      await open(page, { rtl, width, crowd: true });
      const names = ["Write the spec", "Generated task", "Design the home screen"];
      const col = await page.locator('.muharrir-db-tg-col[aria-label*="10"]').first().boundingBox();
      if (!col) throw new Error("no column");
      const boxes: { x: number; w: number; right: number; z: string }[] = [];
      const labels = page.locator(".muharrir-db-tg-event");
      const total = await labels.count();
      expect(total).toBeGreaterThanOrEqual(3);
      // The three events that share Mar 10: those inside its column.
      const inCol = await labels.evaluateAll(
        (els, c) =>
          els
            .map((e) => {
              const r = e.getBoundingClientRect();
              return {
                x: r.left,
                w: r.width,
                right: r.right,
                top: r.top,
                z: getComputedStyle(e).zIndex,
                inside: r.left >= c.x - 1 && r.right <= c.x + c.w + 1,
              };
            })
            .filter((r) => r.inside)
            .sort((a, b) => a.top - b.top),
        { x: col.x, w: col.width },
      );
      void names;
      void boxes;
      expect(inCol.length).toBe(3);
      // A step along the line each (to the right in English, to the left in Arabic), later on top.
      for (let i = 1; i < inCol.length; i++) {
        const prev = inCol[i - 1];
        const cur = inCol[i];
        if (!prev || !cur) throw new Error("missing");
        if (rtl) expect(cur.right).toBeLessThan(prev.right - 4);
        else expect(cur.x).toBeGreaterThan(prev.x + 4);
        expect(Number(cur.z)).toBeGreaterThan(Number(prev.z));
      }
      // Every one stays wide: not a third of the column each.
      for (const e of inCol) expect(e.w).toBeGreaterThan(col.width * 0.6);
      // Titles are one line, cut with an ellipsis, never broken inside a word.
      const titles = await page.locator(".muharrir-db-tg-title").evaluateAll((els) =>
        els.map((e) => {
          const s = getComputedStyle(e);
          return {
            height: e.getBoundingClientRect().height,
            line: Number.parseFloat(s.lineHeight) || Number.parseFloat(s.fontSize) * 1.4,
            nowrap: s.whiteSpace,
            ellipsis: s.textOverflow,
            wrap: s.overflowWrap,
          };
        }),
      );
      for (const t of titles) {
        expect(t.height).toBeLessThan(t.line * 1.5);
        expect(t.nowrap).toBe("nowrap");
        expect(t.ellipsis).toBe("ellipsis");
        expect(t.wrap).toBe("normal");
      }
      await page.locator(".muharrir-db-tg-scroll").screenshot({
        path: `${shots}/calendar-week-${rtl ? "ar" : "en"}-light-${width}-cascade.png`,
      });
    });

    test(`EC-DBE-22 a covered card leaks no text past the card above it (${rtl ? "ar" : "en"}, ${width}px)`, async ({
      page,
    }) => {
      await open(page, { rtl, width, crowd: true });
      const col = await page.locator('.muharrir-db-tg-col[aria-label*="10"]').first().boundingBox();
      if (!col) throw new Error("no column");
      const leaks = await page.locator(".muharrir-db-tg-event").evaluateAll(
        (els, c) => {
          const rect = (e: Element) => e.getBoundingClientRect();
          const inCol = els.filter(
            (e) => rect(e).left >= c.x - 1 && rect(e).right <= c.x + c.w + 1,
          );
          const hit = (a: DOMRect, b: DOMRect) =>
            a.left < b.right - 0.5 &&
            a.right > b.left + 0.5 &&
            a.top < b.bottom - 0.5 &&
            a.bottom > b.top + 0.5;
          const out: string[] = [];
          for (const e of inCol) {
            const above = inCol.filter(
              (o) =>
                o !== e && Number(getComputedStyle(o).zIndex) > Number(getComputedStyle(e).zIndex),
            );
            for (const t of e.querySelectorAll(
              ".muharrir-db-tg-title, .muharrir-db-tg-time, .muharrir-db-tg-home",
            )) {
              if (getComputedStyle(t).visibility === "hidden") continue;
              const range = document.createRange();
              range.selectNodeContents(t);
              const box = range.getBoundingClientRect();
              if (above.some((o) => hit(box, rect(o))))
                out.push(`${e.getAttribute("data-event")}:${t.className}`);
            }
          }
          return { out, covered: inCol.filter((e) => e.hasAttribute("data-cover")).length };
        },
        { x: col.x, w: col.width },
      );
      expect(leaks.covered).toBeGreaterThanOrEqual(2);
      expect(leaks.out).toEqual([]);
      // Each card has a ring in the calendar's own color.
      const ring = await page
        .locator(".muharrir-db-tg-event")
        .first()
        .evaluate((e) => getComputedStyle(e).boxShadow);
      expect(ring).toMatch(/0px 0px 0px 1px/);
    });
  }
}

test.describe("cascade, zoomed", () => {
  test.use({ deviceScaleFactor: 3 });
  for (const rtl of [false, true]) {
    for (const width of [1200, 1000]) {
      test(`EC-DBE-22 the stack up close (${rtl ? "ar" : "en"}, ${width}px)`, async ({ page }) => {
        await open(page, { rtl, width, crowd: true });
        const col = await page
          .locator('.muharrir-db-tg-col[aria-label*="10"]')
          .first()
          .boundingBox();
        if (!col) throw new Error("no column");
        const boxes = await page
          .locator(".muharrir-db-tg-event")
          .evaluateAll((els) =>
            els
              .map((e) => e.getBoundingClientRect())
              .map((r) => ({ x: r.x, y: r.y, w: r.width, h: r.height })),
          );
        const mine = boxes.filter((b) => b.x >= col.x - 1 && b.x + b.w <= col.x + col.width + 1);
        const x = Math.min(...mine.map((b) => b.x)) - 8;
        const y = Math.min(...mine.map((b) => b.y)) - 8;
        const right = Math.max(...mine.map((b) => b.x + b.w)) + 8;
        const bottom = Math.max(...mine.map((b) => b.y + b.h)) + 8;
        await page.screenshot({
          path: `${shots}/calendar-week-${rtl ? "ar" : "en"}-light-${width}-cascade-zoom.png`,
          clip: { x, y, width: right - x, height: bottom - y },
        });
      });
    }
  }
});

test("EC-DBE-22 the time line shows only when the event is tall enough for it", async ({
  page,
}) => {
  await open(page, { rtl: false, width: 1200 });
  // An hour and a half: time and title. Half an hour: the title alone, the time is still in its label.
  await expect(event(page, "Write the spec").locator(".muharrir-db-tg-time")).toHaveCount(1);
  const short = page
    .locator(".muharrir-db-tg-event")
    .filter({ hasNot: page.locator(".muharrir-db-tg-time") });
  expect(await short.count()).toBeGreaterThan(0);
  const first = short.first();
  expect(await first.getAttribute("aria-label")).toMatch(/\d:\d\d/);
});
