import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { box, settled } from "./helpers.ts";

const headers = (page: Page): Promise<string[]> =>
  page.locator(".muharrir-db-th .muharrir-db-th__name").allInnerTexts();
const label = (page: Page, name: string): Locator =>
  page.locator(".muharrir-db-th__label", { hasText: name }).first();
const rowCount = (page: Page): Promise<number> =>
  page.locator('.muharrir-db-body .muharrir-db-td[data-cell$=":0"]').count();

/** Real touches are sent over the Chrome DevTools protocol, which no other engine has. */
const CDP_ONLY = "Synthetic touch is Chromium-only (CDP)";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 1000 });
});

async function open(page: Page, query = ""): Promise<void> {
  await page.goto(`/database.html${query}`);
  await expect(page.locator(".muharrir-database .muharrir-db-tabs").first()).toBeVisible();
}

/** Press on the center of `from`, move in steps to the center of `to`, release. */
async function drag(page: Page, from: Locator, to: Locator, dy = 0): Promise<void> {
  const a = await box(from);
  const b = await box(to);
  await page.mouse.move(a.left + a.width / 2, a.top + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.left + b.width / 2, b.top + b.height / 2 + dy, { steps: 8 });
  await page.mouse.up();
}

test("EC-DBX-32 dragging a column header reorders the fields of the view; a click still sorts", async ({
  page,
}) => {
  await open(page);
  const before = await headers(page);
  expect(before.length).toBeGreaterThan(2);
  const [first, second] = [before[0] ?? "", before[1] ?? ""];
  await drag(page, label(page, first), label(page, second), 0);
  await expect.poll(() => headers(page)).toEqual([second, first, ...before.slice(2)]);
  // A plain click sorts (and is not swallowed by the previous drag).
  await label(page, first).click();
  await expect(page.locator(".muharrir-db-th", { hasText: first }).first()).toHaveAttribute(
    "aria-sort",
    "ascending",
  );
});

test("EC-DBX-32 Alt+Shift+Arrow and the column menu move a column; Esc cancels a drag", async ({
  page,
}) => {
  await open(page);
  const before = await headers(page);
  const name = before[0] ?? "";
  await label(page, name).focus();
  await page.keyboard.press("Alt+Shift+ArrowRight");
  await expect.poll(() => headers(page)).toEqual([before[1] ?? "", name, ...before.slice(2)]);
  await expect(
    page.locator('[role="status"]').filter({ hasText: /moved to position 2/ }),
  ).toHaveCount(1);
  // Menu entry
  await page
    .locator(".muharrir-db-th", { hasText: name })
    .getByRole("button", { name: "Column menu" })
    .click();
  await page.getByRole("menuitem", { name: "Move column before" }).click();
  await expect.poll(() => headers(page)).toEqual(before);
  // Esc cancels
  const a = await box(label(page, name));
  await page.mouse.move(a.left + 8, a.top + 8);
  await page.mouse.down();
  await page.mouse.move(a.left + 260, a.top + 8, { steps: 6 });
  await expect(page.locator(".muharrir-db-th-drop")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.mouse.up();
  expect(await headers(page)).toEqual(before);
});

test("EC-DBX-33 the + bar adds a row on click, several on drag, and drag back removes only empty ones (one undo step)", async ({
  page,
}) => {
  await open(page);
  const n = await rowCount(page);
  const bar = page.locator(".muharrir-db-addrow").first();
  await bar.click();
  await expect.poll(() => rowCount(page)).toBe(n + 1);
  await page.keyboard.press("Escape"); // the new row opens in edit mode; leave it so Ctrl+Z reaches the grid
  // Drag down by ~3 rows.
  const b = await box(bar);
  await page.mouse.move(b.left + 40, b.top + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.left + 40, b.top + b.height / 2 + 36 * 3, { steps: 8 });
  await expect(page.locator(".muharrir-db-ghost")).toBeVisible();
  await page.mouse.up();
  await expect.poll(() => rowCount(page)).toBe(n + 4);
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => rowCount(page)).toBe(n + 1); // one drag = one undo step
  // Drag back up: only the empty row goes; real rows are untouched.
  const again = await box(page.locator(".muharrir-db-addrow").first());
  await page.mouse.move(again.left + 40, again.top + again.height / 2);
  await page.mouse.down();
  await page.mouse.move(again.left + 40, again.top - 36 * 6, { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => rowCount(page)).toBe(n);
});

test("EC-DBX-34 the + after the last column adds one field on click and several on drag", async ({
  page,
}) => {
  await page.setViewportSize({ width: 2400, height: 1000 }); // room to drag outward
  await open(page);
  const before = (await headers(page)).length;
  await page.locator(".muharrir-db-th-add").first().click();
  await expect.poll(async () => (await headers(page)).length).toBe(before + 1);
  const handle = page.locator(".muharrir-db-th-add").first();
  await handle.scrollIntoViewIfNeeded();
  const b = await box(handle);
  await page.mouse.move(b.left + 8, b.top + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.left + 8 + 180 * 2, b.top + b.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => (await headers(page)).length).toBe(before + 3);
});

test("EC-DBX-35 capabilities turn the direct-manipulation features off per editor (?caps=off)", async ({
  page,
}) => {
  await open(page, "?caps=off");
  await expect(page.locator(".muharrir-db-th-add")).toHaveCount(0);
  await expect(page.locator(".muharrir-db-addrow")).toHaveCount(0);
  await expect(page.locator(".muharrir-db-th__label[data-reorder]")).toHaveCount(0);
});

const columnNames = (page: Page): Promise<string[]> =>
  page
    .locator(".muharrir-db-column")
    .evaluateAll((els) => els.map((el) => el.getAttribute("aria-label")?.split(",")[0] ?? ""));

test("EC-DBX-37 board columns reorder by dragging the grip and by Alt+Arrow; Esc cancels", async ({
  page,
}) => {
  await open(page, "?view=board");
  const before = await columnNames(page);
  expect(before.length).toBeGreaterThan(2);
  const grip = (i: number): Locator => page.locator(".muharrir-db-column__grip").nth(i);
  const column = (i: number): Locator => page.locator(".muharrir-db-column").nth(i);
  await column(0).hover();
  // Drag the first column past the second one.
  const a = await box(grip(0));
  const b = await box(column(1));
  await page.mouse.move(a.left + a.width / 2, a.top + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.left + b.width * 0.8, b.top + 30, { steps: 8 });
  await expect(page.locator(".muharrir-db-column[data-column-drop]")).toHaveCount(1);
  await page.mouse.up();
  await expect
    .poll(() => columnNames(page))
    .toEqual([before[1] ?? "", before[0] ?? "", ...before.slice(2)]);
  // Keyboard: Alt+ArrowLeft on the moved column's grip puts it back.
  await grip(1).focus();
  await page.keyboard.press("Alt+ArrowLeft");
  await expect.poll(() => columnNames(page)).toEqual(before);
  // Esc cancels a drag and does not leave the block.
  const c = await box(grip(0));
  await page.mouse.move(c.left + c.width / 2, c.top + c.height / 2);
  await page.mouse.down();
  await page.mouse.move(c.left + 300, c.top + 20, { steps: 6 });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  expect(await columnNames(page)).toEqual(before);
  await expect(page.locator(".muharrir-db-column").first()).toBeVisible();
});

test("EC-DBX-38 the board adds a column (a select option) and capabilities hide it", async ({
  page,
}) => {
  await open(page, "?view=board");
  const n = (await columnNames(page)).length;
  await page.getByRole("button", { name: "Add column" }).click();
  await expect.poll(async () => (await columnNames(page)).length).toBe(n + 1);
  await expect(page.locator(".muharrir-db-column", { hasText: "New column" })).toHaveCount(1);
  await open(page, "?view=board&caps=off");
  await expect(page.getByRole("button", { name: "Add column" })).toHaveCount(0);
  await expect(page.locator(".muharrir-db-column__grip")).toHaveCount(0);
});

test("EC-DBX-39 list and gallery: drag a row/card to reorder (one undo step), the + bar adds rows", async ({
  page,
}) => {
  await open(page, "?view=list");
  const titles = (): Promise<string[]> => page.locator(".muharrir-db-list__title").allInnerTexts();
  const before = await titles();
  expect(before.length).toBeGreaterThan(3);
  const items = page.locator(".muharrir-db-list__row");
  await drag(page, items.nth(0), items.nth(2), 4);
  await expect
    .poll(titles)
    .toEqual([before[1] ?? "", before[2] ?? "", before[0] ?? "", ...before.slice(3)]);
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(titles).toEqual(before);
  await page.locator(".muharrir-db-addrow").click();
  await expect(page.locator(".muharrir-db-list__row")).toHaveCount(before.length + 1); // the new row opens in edit mode

  await open(page, "?view=gallery");
  const cards = page.locator(".muharrir-db-card");
  const names = (): Promise<string[]> => page.locator(".muharrir-db-card__title").allInnerTexts();
  const g = await names();
  expect(g.length).toBeGreaterThan(2);
  const a = await box(cards.nth(0));
  const c = await box(cards.nth(2));
  await page.mouse.move(a.left + 20, a.top + 20);
  await page.mouse.down();
  await page.mouse.move(c.left + c.width * 0.8, c.top + 30, { steps: 8 });
  await expect(page.locator(".muharrir-db-drop--v")).toBeVisible();
  await page.mouse.up();
  await expect.poll(names).toEqual([g[1] ?? "", g[2] ?? "", g[0] ?? "", ...g.slice(3)]);
});

/**
 * Press, move and release within one task: no frame is drawn in between, and the last move stops short of the release.
 * Browsers differ in how many moves and frames they fit into a quick drag; where it lands must not.
 */
async function flick(page: Page, from: Locator, to: Locator, dy = 0): Promise<void> {
  const a = await box(from);
  const b = await box(to);
  const [x1, y1] = [a.left + a.width / 2, a.top + a.height / 2];
  const [x2, y2] = [b.left + b.width / 2, b.top + b.height / 2 + dy];
  await page.evaluate(
    ([x1, y1, x2, y2]) => {
      const fire = (type: string, x: number, y: number): void => {
        document.elementFromPoint(x, y)?.dispatchEvent(
          new PointerEvent(type, {
            clientX: x,
            clientY: y,
            button: 0,
            pointerId: 1,
            pointerType: "mouse",
            isPrimary: true,
            bubbles: true,
            cancelable: true,
          }),
        );
      };
      fire("pointerdown", x1, y1);
      fire("pointermove", x1 + (x2 - x1) / 4, y1 + (y2 - y1) / 4);
      fire("pointerup", x2, y2);
    },
    [x1, y1, x2, y2] as const,
  );
}

test("EC-DBX-39 a quick release lands where the pointer was let go, not where the last move or frame saw it", async ({
  page,
}) => {
  const titles = (selector: string): Promise<string[]> => page.locator(selector).allInnerTexts();
  const third = (b: string[]): string[] => [b[1] ?? "", b[2] ?? "", b[0] ?? "", ...b.slice(3)];

  await open(page, "?view=list");
  const rows = await titles(".muharrir-db-list__title");
  const items = page.locator(".muharrir-db-list__row");
  await flick(page, items.nth(0), items.nth(2), 4);
  await expect.poll(() => titles(".muharrir-db-list__title")).toEqual(third(rows));

  await open(page);
  const columns = await headers(page);
  await flick(page, label(page, columns[0] ?? ""), label(page, columns[2] ?? ""));
  await expect.poll(() => headers(page)).toEqual(third(columns));

  await open(page, "?view=calendar");
  const event = page.locator(".muharrir-db-cal-event").first();
  const dayOf = (): Promise<number> =>
    event.evaluate((el) => Number(el.closest<HTMLElement>("[data-day]")?.dataset["day"]));
  const day = await dayOf();
  await flick(
    page,
    event,
    page.locator(`.muharrir-db-cal-day[data-day="${day + 2 * 86_400_000}"]`),
  );
  await expect.poll(dayOf).toBe(day + 2 * 86_400_000);
});

test("EC-DBX-40 capabilities off: list and gallery rows stay put and the + bar is gone", async ({
  page,
}) => {
  await open(page, "?view=list&caps=off");
  await expect(page.locator(".muharrir-db-addrow")).toHaveCount(0);
  const titles = (): Promise<string[]> => page.locator(".muharrir-db-list__title").allInnerTexts();
  const before = await titles();
  const items = page.locator(".muharrir-db-list__row");
  await drag(page, items.nth(0), items.nth(2), 4);
  expect(await titles()).toEqual(before);
});

test("EC-DBX-41 calendar: dragging across empty days creates an event spanning them; Esc cancels", async ({
  page,
}) => {
  await open(page, "?view=calendar");
  const day = (n: number): Locator =>
    page
      .locator(".muharrir-db-cal-day:not([data-out])")
      .filter({ has: page.locator(".muharrir-db-cal-num", { hasText: new RegExp(`^${n}$`) }) })
      .first();
  const events = page.locator(".muharrir-db-cal-event");
  const before = await events.count();
  const a = await box(day(17));
  const b = await box(day(19));
  await page.mouse.move(a.left + a.width / 2, a.top + a.height - 8);
  await page.mouse.down();
  await page.mouse.move(b.left + b.width / 2, b.top + b.height - 8, { steps: 8 });
  await expect(page.locator(".muharrir-db-cal-day[data-range]")).toHaveCount(3);
  await page.mouse.up();
  await expect(events).toHaveCount(before + 1);
  await expect(page.locator(".muharrir-db-popover, [role=dialog]").first()).toBeVisible(); // the new event opens its popover
  await page.keyboard.press("Escape");
  // Esc cancels a drag in progress.
  const c = await box(day(24));
  const d = await box(day(26));
  await page.mouse.move(c.left + c.width / 2, c.top + c.height - 8);
  await page.mouse.down();
  await page.mouse.move(d.left + d.width / 2, d.top + d.height - 8, { steps: 6 });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(events).toHaveCount(before + 1);
  await expect(page.locator(".muharrir-db-cal-day[data-range]")).toHaveCount(0);
});

test("EC-DBX-42 time grid: dragging down an empty column creates a timed event for the covered slots", async ({
  page,
}) => {
  await page.goto("/database.html?timed&view=calendar");
  await expect(page.locator(".muharrir-db-tg")).toBeVisible();
  const col = page.locator('.muharrir-db-tg-col[aria-label*="Mar 13"]');
  await col.scrollIntoViewIfNeeded();
  const b = await box(col);
  const x = b.left + b.width / 2;
  const y = b.top + 48 * 11; // 11:00 on the grid (the visible part starts around 08:00)
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 96, { steps: 8 }); // two hours
  await expect(page.locator(".muharrir-db-tg-range")).toBeVisible();
  await page.mouse.up();
  const created = page.locator(".muharrir-db-tg-event").filter({ hasText: /11:00\s?AM/ });
  await expect(created).toHaveCount(1);
  await expect(created).toHaveAttribute("aria-label", /11:00\s?AM.*1:00\s?PM/);
});

test("EC-DBX-43 timeline: the new-item lane creates an item by dragging across days (click = one day); capabilities hide it", async ({
  page,
}) => {
  await open(page, "?view=timeline");
  const bars = page.locator(".muharrir-db-tl-bar");
  const before = await bars.count();
  const lane = page.locator(".muharrir-db-tl-newlane");
  await lane.scrollIntoViewIfNeeded();
  const b = await box(lane);
  const view = await box(page.locator(".muharrir-db-tl-scroll"));
  const y = b.top + b.height / 2;
  const x = Math.max(b.left, view.left + 260) + 20; // inside the visible part of the lane
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 14 * 6, y, { steps: 8 }); // six days at the default week zoom
  await expect(page.locator(".muharrir-db-tl-ghost")).toBeVisible();
  await page.mouse.up();
  await expect(bars).toHaveCount(before + 1);
  // The created bar spans about a week (6 days drag = 7 inclusive days).
  const widths = await bars.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().width));
  expect(Math.max(...widths)).toBeGreaterThan(14 * 6);
  await open(page, "?view=timeline&caps=off");
  await expect(page.locator(".muharrir-db-tl-newlane")).toHaveCount(0);
});

test("EC-DBX-45 a relation can be made two-way from the field editor: the related database gets the paired field, filled from the existing links", async ({
  page,
}) => {
  await open(page, "?relations");
  const tasksDb = page.locator(".muharrir-database").nth(0);
  const projectsDb = page.locator(".muharrir-database").nth(1);
  await expect(tasksDb.locator(".muharrir-db-th__name", { hasText: "Projects" })).toHaveCount(0);
  await projectsDb
    .locator(".muharrir-db-th", { hasText: "Tasks" })
    .first()
    .getByRole("button", { name: "Column menu" })
    .click();
  await page.getByRole("menuitem", { name: "Edit field" }).click();
  await page.getByLabel("Also show on the related database").check();
  await page.getByLabel("Name on the related database").fill("Project");
  await page.getByRole("button", { name: "Save" }).click();
  const header = tasksDb.locator(".muharrir-db-th__name", { hasText: "Project" });
  await expect(header).toHaveCount(1);
  // The task "Write the spec" was linked from Apollo, so the new column shows Apollo for it.
  await header.scrollIntoViewIfNeeded();
  const col = await tasksDb
    .locator(".muharrir-db-th")
    .evaluateAll((els) => els.findIndex((el) => el.textContent?.includes("Project")) - 1);
  await expect(tasksDb.locator(`.muharrir-db-td[data-cell="0:${col}"]`)).toContainText("Apollo");
});

for (const theme of ["light", "dark"] as const) {
  for (const rtl of [false, true]) {
    test(`EC-DBX-36 table handles are accessible ${theme}/${rtl ? "ar" : "en"}`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: theme });
      await open(page, rtl ? "?rtl" : "");
      await settled(page);
      const results = await new AxeBuilder({ page })
        .include(".muharrir-database")
        .disableRules(["region"])
        .analyze();
      expect(results.violations).toEqual([]);
    });
  }
}

test("EC-DBX-46 timeline hour zoom: timed bars sit at their time (40 px per hour), Alt+Arrow moves by 15 minutes, a drag snaps to 15 minutes", async ({
  page,
}) => {
  await page.goto("/database.html?timed&view=timeline");
  await expect(page.locator(".muharrir-db-timeline")).toBeVisible();
  await page.getByRole("button", { name: "Hour", exact: true }).click();
  const spec = page.locator('.muharrir-db-tl-bar[aria-label^="Write the spec"]');
  const design = page.locator('.muharrir-db-tl-bar[aria-label^="Design the home screen"]');
  const deploy = page.locator('.muharrir-db-tl-bar[aria-label^="Set up the deploy pipeline"]');
  await spec.scrollIntoViewIfNeeded();
  const a = await box(spec);
  const b = await box(design);
  // 09:00–10:30 is 90 minutes = 60 px; 10:00–11:00 = 40 px; the start-only deploy task lasts an hour.
  expect(Math.round(a.width)).toBe(60);
  expect(Math.round(b.width)).toBe(40);
  expect(Math.round((await box(deploy)).width)).toBe(40);
  expect(Math.round(b.left - a.left)).toBe(40); // one hour later
  // Keyboard: Alt+ArrowRight moves the bar by 15 minutes (10 px).
  await design.focus();
  await page.keyboard.press("Alt+ArrowRight");
  await expect.poll(async () => Math.round((await box(design)).left - b.left)).toBe(10);
  // Drag: 25 px is 37.5 minutes → snaps to 45 minutes (30 px) from where it now is.
  const now = await box(design);
  await page.mouse.move(now.left + 20, now.top + now.height / 2);
  await page.mouse.down();
  await page.mouse.move(now.left + 20 + 25, now.top + now.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => Math.round((await box(design)).left - now.left)).toBe(30);
  // One undo step each: two undos restore the original position.
  await design.focus();
  await page.keyboard.press("ControlOrMeta+z");
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(async () => Math.round((await box(design)).left - b.left)).toBe(0);
});

test.describe("EC-DBX-47 time grid touch drag", () => {
  test.use({ hasTouch: true });
  test.beforeEach(({ browserName }) => {
    test.skip(browserName !== "chromium", CDP_ONLY);
  });

  async function touch(
    page: Page,
    points: readonly { x: number; y: number; wait?: number }[],
  ): Promise<void> {
    const cdp = await page.context().newCDPSession(page);
    const [first, ...rest] = points;
    if (!first) return;
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: first.x, y: first.y }],
    });
    for (const p of rest) {
      if (p.wait) await page.waitForTimeout(p.wait);
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: p.x, y: p.y }],
      });
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  }

  test("a press-and-hold then a move reschedules by snapped minutes; a quick swipe does not", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1200, height: 1000 });
    await page.goto("/database.html?timed&view=calendar");
    await expect(page.locator(".muharrir-db-tg")).toBeVisible();
    const design = page.locator('.muharrir-db-tg-event[aria-label^="Design the home screen"]');
    const label = (): Promise<string | null> => design.getAttribute("aria-label");
    expect(await label()).toMatch(/10:00\s?AM.*11:00\s?AM/);
    const b = await box(design);
    const x = b.left + b.width / 2;
    const y = b.top + 12;
    // A quick swipe over the event: scroll, no reschedule.
    await touch(page, [
      { x, y },
      { x, y: y + 30 },
      { x, y: y + 60 },
    ]);
    expect(await label()).toMatch(/10:00\s?AM.*11:00\s?AM/);
    // Hold (350 ms), then move down 24 px = 30 minutes.
    await touch(page, [
      { x, y },
      { x, y: y + 2, wait: 500 },
      { x, y: y + 14 },
      { x, y: y + 24 },
    ]);
    await expect.poll(label).toMatch(/10:30\s?AM.*11:30\s?AM/);
  });
});

test.describe("EC-DBX-48 month calendar touch drag", () => {
  test.use({ hasTouch: true });
  test.beforeEach(({ browserName }) => {
    test.skip(browserName !== "chromium", CDP_ONLY);
  });

  async function touch(
    page: Page,
    points: readonly { x: number; y: number; wait?: number }[],
  ): Promise<void> {
    const cdp = await page.context().newCDPSession(page);
    const [first, ...rest] = points;
    if (!first) return;
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: first.x, y: first.y }],
    });
    for (const p of rest) {
      if (p.wait) await page.waitForTimeout(p.wait);
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: p.x, y: p.y }],
      });
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  }

  test("a press-and-hold then a move reschedules to another day; a quick swipe does not", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1200, height: 1000 });
    await open(page, "?view=calendar");
    const event = page.locator(".muharrir-db-cal-event").first();
    await expect(event).toBeVisible();
    const dayOf = (): Promise<string | null> =>
      event.evaluate((el) => el.closest<HTMLElement>("[data-day]")?.dataset["day"] ?? null);
    const first = await dayOf();
    const b = await box(event);
    const x = b.left + b.width / 2;
    const y = b.top + b.height / 2;
    // Two cells to the right on the same week row (one column is about a seventh of the grid).
    const grid = await box(page.locator(".muharrir-db-cal-day").first());
    const dx = grid.width * 2;
    // A quick swipe over the event: no reschedule.
    await touch(page, [
      { x, y },
      { x: x + dx / 2, y },
      { x: x + dx, y },
    ]);
    expect(await dayOf()).toBe(first);
    // Hold, then move two days.
    await touch(page, [
      { x, y },
      { x: x + 2, y, wait: 500 },
      { x: x + dx / 2, y },
      { x: x + dx, y },
    ]);
    await expect.poll(dayOf).not.toBe(first);
  });
});

test.describe("EC-DBX-49 timeline pinch zoom", () => {
  test.use({ hasTouch: true });
  test.beforeEach(({ browserName }) => {
    test.skip(browserName !== "chromium", CDP_ONLY);
  });

  const pressed = (page: Page): Locator =>
    page.locator('.muharrir-db-timeline [role=group] button[aria-pressed="true"]');

  test("spreading two fingers zooms in one level, pinching zooms out; Ctrl+wheel steps too", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1200, height: 1000 });
    await open(page, "?view=timeline");
    await expect(page.locator(".muharrir-db-tl-scroll")).toBeVisible();
    const start = (await pressed(page).textContent()) ?? "";
    const b = await box(page.locator(".muharrir-db-tl-scroll"));
    const cx = b.left + b.width / 2;
    const cy = b.top + 80;
    const cdp = await page.context().newCDPSession(page);
    const fingers = (gap: number): { x: number; y: number; id: number }[] => [
      { x: cx - gap, y: cy, id: 1 },
      { x: cx + gap, y: cy, id: 2 },
    ];
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: fingers(40) });
    for (const gap of [50, 65, 80, 100]) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: fingers(gap) });
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect.poll(async () => pressed(page).textContent()).not.toBe(start);
    const zoomedIn = await pressed(page).textContent();
    // Pinch back together: one level out again.
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: fingers(100) });
    for (const gap of [80, 60, 40]) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: fingers(gap) });
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect.poll(async () => pressed(page).textContent()).not.toBe(zoomedIn);
    // Ctrl+wheel (trackpad pinch) steps one level per 120 px of travel.
    const before = await pressed(page).textContent();
    await page.mouse.move(cx, cy);
    await page.keyboard.down("Control");
    await page.mouse.wheel(0, -130);
    await page.keyboard.up("Control");
    await expect.poll(async () => pressed(page).textContent()).not.toBe(before);
  });
});

test("EC-DBX-50 a row's own time zone is shown beside the grid time (view zone UTC, event in New York)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1200, height: 1000 });
  await page.goto("/database.html?timed&zones&view=calendar");
  await expect(page.locator(".muharrir-db-tg")).toBeVisible();
  const design = page.locator('.muharrir-db-tg-event[aria-label^="Design the home screen"]');
  await expect(design.locator(".muharrir-db-tg-home")).toHaveText("6:00 AM New York");
  await expect(design).toHaveAttribute("aria-label", /6:00 AM New York/);
  // Events without a zone of their own show nothing extra.
  const other = page.locator('.muharrir-db-tg-event[aria-label^="Write the spec"]');
  if ((await other.count()) > 0) await expect(other.locator(".muharrir-db-tg-home")).toHaveCount(0);
  await settled(page);
  await page.screenshot({ path: ".screenshots/database-direct/calendar-home-zone-light-en.png" });
});

test("Esc cancels moving a row, resizing a column and dragging a timeline bar, and stays in the block", async ({
  page,
}) => {
  /** Drag `from` by `dx, dy`, press Esc before the release. */
  const cancelled = async (from: Locator, dx: number, dy: number): Promise<void> => {
    const b = await box(from);
    await page.mouse.move(b.left + b.width / 2, b.top + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.left + b.width / 2 + dx, b.top + b.height / 2 + dy, { steps: 6 });
    await page.keyboard.press("Escape");
    await page.mouse.up();
  };
  await open(page);
  await page.getByRole("button", { name: /^Sort/ }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /Remove/ })
    .first()
    .click();
  await page.keyboard.press("Escape");
  const names = page.locator('.muharrir-db-body .muharrir-db-td[data-cell$=":0"]');
  const before = await names.allInnerTexts();
  await names.first().hover();
  await cancelled(page.locator(".muharrir-db-grip").first(), 0, 90);
  expect(await names.allInnerTexts()).toEqual(before);
  await expect(page.locator(".muharrir-db-drop")).toHaveCount(0);
  const th = page.locator(".muharrir-db-th").nth(1);
  const width = (await box(th)).width;
  await cancelled(page.locator(".muharrir-db-th__resize").first(), 80, 0);
  expect((await box(th)).width).toBe(width);
  await open(page, "?view=timeline");
  const bar = page.locator(".muharrir-db-tl-bar").first();
  const at = (await box(bar)).left;
  await cancelled(bar, 90, 0);
  expect((await box(bar)).left).toBe(at);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

for (const rtl of [false, true])
  test(`the timeline opens at today: its bars never jump there (${rtl ? "ar" : "en"})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1200, height: 1000 });
    // Where the first bar is in every frame that is drawn.
    await page.addInitScript(() => {
      const seen: number[] = [];
      (window as unknown as { __bars: number[] }).__bars = seen;
      const look = (): void => {
        const bar = document.querySelector<HTMLElement>(".muharrir-db-tl-bar");
        if (bar) seen.push(Math.round(bar.getBoundingClientRect().left));
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
    await page.goto(`/database.html?view=timeline${rtl ? "&rtl" : ""}`);
    await expect(page.locator(".muharrir-db-tl-bar").first()).toBeVisible();
    const bars = (): Promise<number[]> =>
      page.evaluate(() => (window as unknown as { __bars: number[] }).__bars);
    await expect.poll(async () => (await bars()).length).toBeGreaterThan(10);
    expect([...new Set(await bars())]).toHaveLength(1);
  });
