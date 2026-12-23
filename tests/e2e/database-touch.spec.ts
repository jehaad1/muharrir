import { expect, type Locator, type Page, test } from "@playwright/test";
import { box } from "./helpers.ts";

/** A phone: a coarse pointer, a narrow screen. Synthetic touch in Chromium; a real device is a separate check. */
test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

test.beforeEach(({ browserName }) => {
  test.skip(browserName !== "chromium", "Synthetic touch is Chromium-only (CDP)");
});

interface Point {
  readonly x: number;
  readonly y: number;
}

async function open(page: Page, query = ""): Promise<void> {
  await page.goto(`/database.html${query}`);
  await expect(page.locator(".muharrir-database .muharrir-db-tabs").first()).toBeVisible();
}

const center = async (l: Locator): Promise<Point> => {
  const b = await box(l);
  return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
};

/** One finger from `from` to `to`: `rest` ms on the first point (0 = a swipe) and `stay` ms on the last. */
async function finger(page: Page, from: Point, to: Point, rest = 500, stay = 0): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  const send = (type: "touchStart" | "touchMove" | "touchEnd", at?: Point): Promise<unknown> =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: at ? [at] : [] });
  await send("touchStart", from);
  if (rest > 0) await page.waitForTimeout(rest);
  for (let i = 1; i <= 8; i++) {
    await send("touchMove", {
      x: from.x + ((to.x - from.x) * i) / 8,
      y: from.y + ((to.y - from.y) * i) / 8,
    });
    await page.waitForTimeout(20);
  }
  if (stay > 0) await page.waitForTimeout(stay);
  await send("touchEnd");
  await cdp.detach();
}

const names = (page: Page): Promise<string[]> =>
  page.locator('.muharrir-db-body .muharrir-db-td[data-cell$=":0"]').allInnerTexts();
const pageScrollsSideways = (page: Page): Promise<boolean> =>
  page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
  );

/** Pairs of the elements `selector` finds that are drawn over each other. */
const crossing = (page: Page, selector: string): Promise<string[]> =>
  page.locator(selector).evaluateAll((els) => {
    const at = els
      .map((e) => ({ text: e.textContent ?? "", box: e.getBoundingClientRect(), el: e }))
      // A value on a line its row does not show is not drawn.
      .filter((e) => e.box.top < (e.el.parentElement?.getBoundingClientRect().bottom ?? 0));
    if (at.length < 6) return [`only ${at.length} elements`];
    return at.flatMap((a, i) =>
      at
        .slice(i + 1)
        .filter(
          (b) =>
            Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left) > 1 &&
            Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top) > 1,
        )
        .map((b) => `${a.text} over ${b.text}`),
    );
  });

for (const rtl of [false, true]) {
  const q = rtl ? "&rtl" : "";
  const lang = rtl ? "ar" : "en";
  const sign = rtl ? -1 : 1;

  test(`a finger moves a table row by its one handle; a tap on it opens the row's menu (${lang})`, async ({
    page,
  }) => {
    await open(page, `?view=table${q}`);
    // Manual order: the sample's first view is sorted, and a sorted table has no row order to change.
    await page.getByRole("button", { name: rtl ? /^ترتيب/ : /^Sort/ }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: rtl ? /إزالة/ : /Remove/ })
      .first()
      .click();
    await page.keyboard.press("Escape");
    const before = await names(page);
    const more = page.locator(".muharrir-db-row__more");
    const from = await center(more.nth(0));
    await finger(page, from, { x: from.x, y: from.y + 44 * 2.3 }, 0);
    await expect
      .poll(() => names(page))
      .toEqual([before[1], before[2], before[0], ...before.slice(3)]);
    await expect(page.getByRole("menu")).toHaveCount(0);
    await more.nth(1).tap();
    await expect(page.getByRole("menu")).toBeVisible();
  });

  test(`a resting finger moves a column, and its edge resizes it (${lang})`, async ({ page }) => {
    await open(page, `?view=table${q}`);
    const th = page.locator(".muharrir-db-th__name");
    const [first, second] = await th.allInnerTexts();
    const width = async (): Promise<number> =>
      (await box(page.locator(".muharrir-db-th").nth(1))).width;
    const w = await width();
    // The first column fills a phone: its far edge is reached by scrolling the table.
    const handle = page.locator(".muharrir-db-th__resize").first();
    await handle.scrollIntoViewIfNeeded();
    const edge = await center(handle);
    await finger(page, edge, { x: edge.x - 60 * sign, y: edge.y }, 0);
    await expect.poll(width).toBeCloseTo(w - 60, -1);
    const a = await center(th.nth(0));
    await finger(page, a, { x: a.x + (await width()) * sign, y: a.y });
    await expect.poll(async () => (await th.allInnerTexts()).slice(0, 2)).toEqual([second, first]);
  });

  test(`a resting finger reorders the gallery; a swipe only scrolls it (${lang})`, async ({
    page,
  }) => {
    await open(page, `?view=gallery${q}`);
    const titles = (): Promise<string[]> =>
      page.locator(".muharrir-db-card__title").allInnerTexts();
    const before = await titles();
    const card = await box(page.locator(".muharrir-db-card").first());
    const from = { x: card.left + card.width / 2, y: card.top + 30 };
    await finger(page, from, { x: from.x, y: from.y + 40 }, 0);
    expect(await titles()).toEqual(before);
    await page.evaluate(() => scrollTo(0, 0));
    await page.locator(".muharrir-db-gallery").evaluate((el) => {
      el.scrollTop = 0;
    });
    const again = await box(page.locator(".muharrir-db-card").first());
    const start = { x: from.x, y: again.top + 30 };
    await finger(page, start, { x: start.x, y: start.y + card.height + 60 });
    await expect.poll(async () => (await titles()).slice(0, 2)).toEqual([before[1], before[0]]);
  });

  test(`board: a resting finger moves a card, the grip moves its column (${lang})`, async ({
    page,
  }) => {
    await open(page, `?view=board${q}`);
    const column = page.locator(".muharrir-db-column");
    const cards = column.nth(0).locator(".muharrir-db-card__title");
    const before = await cards.allInnerTexts();
    const from = await center(cards.nth(0));
    const last = await box(column.nth(0).locator(".muharrir-db-card").last());
    await finger(page, from, { x: from.x, y: last.top + last.height - 4 });
    await expect.poll(() => cards.allInnerTexts()).toEqual([...before.slice(1), before[0]]);
    const order = (): Promise<(string | null)[]> =>
      column.evaluateAll((els) => els.map((el) => el.getAttribute("data-column")));
    const keys = await order();
    const grip = await center(page.locator(".muharrir-db-column__grip").first());
    // The next column is mostly off the screen: held at the edge, the board scrolls to it.
    const edge = { x: rtl ? 25 : 365, y: grip.y };
    await finger(page, grip, edge, 0, 600);
    await expect.poll(async () => (await order()).indexOf(keys[0] ?? "")).toBeGreaterThan(0);
  });

  test(`calendar: a resting finger across empty days creates an item that long (${lang})`, async ({
    page,
  }) => {
    await open(page, `?view=calendar${q}`);
    const week = page.locator(".muharrir-db-cal-week").last();
    await week.scrollIntoViewIfNeeded();
    const event = page.locator(".muharrir-db-cal-event");
    const count = await event.count();
    const day = async (i: number): Promise<Point> => {
      const b = await box(week.locator(".muharrir-db-cal-day").nth(i));
      return { x: b.left + b.width / 2, y: b.top + b.height - 14 };
    };
    await finger(page, await day(1), await day(3), 0);
    await expect(event).toHaveCount(count); // a swipe creates nothing
    await finger(page, await day(1), await day(3));
    await expect(event).toHaveCount(count + 1);
    const span = await week
      .locator(".muharrir-db-cal-event")
      .last()
      .evaluate((el) => (el as HTMLElement).style.getPropertyValue("--muharrir-cal-span"));
    expect(span).toBe("3");
  });

  test(`timeline: a finger creates along the "new" lane and moves a bar (${lang})`, async ({
    page,
  }) => {
    await open(page, `?view=timeline${q}`);
    const bars = page.locator(".muharrir-db-tl-bar");
    const count = await bars.count();
    const b = await box(page.locator(".muharrir-db-timeline").first());
    const lane = await center(page.locator(".muharrir-db-tl-newlane"));
    const x = rtl ? b.left + 120 : b.left + b.width - 120;
    await finger(page, { x, y: lane.y }, { x: x + 50 * sign, y: lane.y });
    await expect(bars).toHaveCount(count + 1);
    const visible = bars.first();
    await visible.scrollIntoViewIfNeeded();
    const from = await center(visible);
    await finger(page, from, { x: from.x + 42 * sign, y: from.y }, 0);
    await expect
      .poll(async () => Math.round(((await center(visible)).x - from.x) * sign))
      .toBeGreaterThan(20);
    await expect(page.getByRole("dialog")).toHaveCount(0); // the drag's click opens nothing
  });

  test(`hour grid: a resting finger down an empty day creates a timed item (${lang})`, async ({
    page,
  }) => {
    await open(page, `?timed&view=calendar${q}`);
    const event = page.locator(".muharrir-db-tg-event");
    await expect(event.first()).toBeVisible();
    const count = await event.count();
    const scroll = page.locator(".muharrir-db-tg-scroll");
    await scroll.scrollIntoViewIfNeeded();
    const view = await box(scroll);
    const col = await box(page.locator(".muharrir-db-tg-col").nth(1));
    const from = { x: col.left + col.width / 2, y: view.top + 60 };
    await finger(page, from, { x: from.x, y: from.y + 96 });
    await expect(event).toHaveCount(count + 1);
  });
}

for (const rtl of [false, true])
  test(`on a phone nothing is drawn over anything else and the toolbar is one row inside the block (${rtl ? "ar" : "en"})`, async ({
    page,
  }) => {
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await open(page, `?view=list${rtl ? "&rtl" : ""}`);
      const block = await box(page.locator(".muharrir-db"));
      const add = page.locator(".muharrir-db-new");
      const search = page.locator(".muharrir-db-search");
      for (const el of [add, search, page.locator(".muharrir-db-tabs").first()]) {
        const at = await box(el);
        expect(at.left, `inside the block at ${width}`).toBeGreaterThanOrEqual(block.left - 1);
        expect(at.right, `inside the block at ${width}`).toBeLessThanOrEqual(block.right + 1);
      }
      expect(Math.abs((await center(add)).y - (await center(search)).y)).toBeLessThan(4);
      expect(await crossing(page, ".muharrir-db-list__title, .muharrir-db-list__prop")).toEqual([]);
      await expect(page.locator(".muharrir-db-list__prop").first()).toBeVisible();

      await open(page, `?view=calendar${rtl ? "&rtl" : ""}`);
      const days = ".muharrir-db-cal-wd, .muharrir-db-cal-num";
      expect(await crossing(page, days)).toEqual([]);
    }
  });

for (const view of ["table", "board", "list", "gallery", "calendar", "timeline", "chart"])
  test(`the ${view} view does not make the page scroll sideways on a phone`, async ({ page }) => {
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await open(page, `?view=${view}`);
      await expect(page.locator(".muharrir-db")).toBeVisible();
      expect(await pageScrollsSideways(page), `${view} at ${width}`).toBe(false);
    }
  });

test("the line under the header runs below the checkbox too", async ({ page }) => {
  await open(page);
  const covered = await page.locator(".muharrir-db-row--head").evaluate((row) => {
    const line = row.getBoundingClientRect().bottom - 1;
    return [...row.children].filter((cell) => cell.getBoundingClientRect().bottom > line + 0.01)
      .length;
  });
  expect(covered).toBe(0);
});
