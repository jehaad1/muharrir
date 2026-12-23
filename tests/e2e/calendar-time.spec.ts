import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { settled } from "./helpers.ts";

const event = (page: Page, name: string): Locator =>
  page.locator(".muharrir-db-tg-event", { hasText: name });
const column = (page: Page, day: string): Locator =>
  page.locator(`.muharrir-db-tg-col[aria-label*="${day}"]`);

async function open(page: Page, query = ""): Promise<void> {
  await page.setViewportSize({ width: 1200, height: 1000 });
  await page.goto(`/database.html?timed&view=calendar${query}`);
  await expect(page.locator(".muharrir-db-tg")).toBeVisible();
}

const label = (page: Page, name: string): Promise<string | null> =>
  event(page, name).getAttribute("aria-label");

test("EC-DBE-22 time grid: timed events sit at their time, overlaps cascade, all-day events stay in the row above", async ({
  page,
}) => {
  await open(page);
  // "Write the spec" 09:00–10:30 and "Design the home screen" 10:00–11:00 on Tue 10 March overlap.
  expect(await label(page, "Write the spec")).toMatch(/9:00\s?AM.*10:30\s?AM/);
  expect(await label(page, "Design the home screen")).toMatch(/10:00\s?AM.*11:00\s?AM/);
  const a = await event(page, "Write the spec").boundingBox();
  const b = await event(page, "Design the home screen").boundingBox();
  const col = await column(page, "Mar 10").boundingBox();
  if (!a || !b || !col) throw new Error("not laid out");
  // Overlaps cascade: the first event spans the column, the later one sits on top a step along and stays wide.
  expect(Math.abs(a.width - col.width)).toBeLessThan(2);
  expect(b.x - a.x).toBeGreaterThan(8);
  expect(b.x - a.x).toBeLessThan(col.width * 0.3);
  expect(b.width).toBeGreaterThan(col.width * 0.7);
  expect(Math.abs(b.x + b.width - (a.x + a.width))).toBeLessThan(2);
  // 48 px per hour: 10:00 is 1 hour below 09:00; the 09:00 event is 1.5 h tall.
  expect(Math.round(b.y - a.y)).toBe(48);
  expect(Math.round(a.height)).toBe(72);
  // A start without an end lasts an hour.
  expect(await label(page, "Set up the deploy pipeline")).toMatch(/2:00\s?PM.*3:00\s?PM/);
  // The date-only task is an all-day bar, not on the hour grid.
  await expect(
    page.locator(".muharrir-db-tg-event", { hasText: "Write release notes" }),
  ).toHaveCount(0);
  await expect(
    page.locator(".muharrir-db-cal-event", { hasText: "Write release notes" }),
  ).toBeVisible();
  // The "now" line (12:00 UTC) is in today's column, halfway down the day.
  const now = await column(page, "Mar 10").locator(".muharrir-db-tg-now").boundingBox();
  if (!now) throw new Error("no now line");
  expect(Math.abs(now.y - col.y - col.height / 2)).toBeLessThan(2);
});

test("EC-DBE-23 time grid keyboard: Alt+Up/Down moves 15 minutes, Alt+Shift resizes, Alt+Left/Right changes the day, Ctrl+Z undoes", async ({
  page,
}) => {
  await open(page);
  const design = event(page, "Design the home screen");
  await design.focus();
  await page.keyboard.press("Alt+ArrowDown");
  await expect.poll(() => label(page, "Design the home screen")).toMatch(/10:15\s?AM.*11:15\s?AM/);
  await expect(design).toBeFocused(); // focus survives the update
  await page.keyboard.press("Alt+Shift+ArrowDown");
  await expect.poll(() => label(page, "Design the home screen")).toMatch(/10:15\s?AM.*11:30\s?AM/);
  await page.keyboard.press("Alt+ArrowRight");
  await expect(
    column(page, "Mar 11").locator(".muharrir-db-tg-event", { hasText: "Design the home screen" }),
  ).toHaveCount(1);
  // Each undo re-creates the event's element; focus follows it, so the next key still reaches the grid.
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press("ControlOrMeta+z");
    await expect(page.locator(".muharrir-db-tg-event:focus")).toHaveCount(1);
  }
  await expect.poll(() => label(page, "Design the home screen")).toMatch(/10:00\s?AM.*11:00\s?AM/);
  await expect(
    column(page, "Mar 10").locator(".muharrir-db-tg-event", { hasText: "Design the home screen" }),
  ).toHaveCount(1);
});

test("EC-DBE-24 time grid pointer: drag moves in snapped steps and across days, the bottom edge resizes, Esc cancels, a click opens", async ({
  page,
}) => {
  await open(page);
  const spec = event(page, "Write the spec");
  const box = await spec.boundingBox();
  if (!box) throw new Error("no box");
  const cx = box.x + box.width / 2;
  // One hour down (48 px).
  await page.mouse.move(cx, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(cx, box.y + 20 + 24, { steps: 4 });
  await page.mouse.move(cx, box.y + 20 + 48, { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => label(page, "Write the spec")).toMatch(/10:00\s?AM.*11:30\s?AM/);
  // Another day to the right (one column).
  const col = await column(page, "Mar 10").boundingBox();
  const moved = await spec.boundingBox();
  if (!col || !moved) throw new Error("no box");
  // Grab the strip the later, overlapping event leaves uncovered.
  await page.mouse.move(moved.x + 4, moved.y + 10);
  await page.mouse.down();
  await page.mouse.move(moved.x + 4 + col.width, moved.y + 10, { steps: 6 });
  await page.mouse.up();
  await expect(
    column(page, "Mar 11").locator(".muharrir-db-tg-event", { hasText: "Write the spec" }),
  ).toHaveCount(1);
  // Resize: grab the bottom edge and pull 24 px (30 minutes).
  const t = await spec.boundingBox();
  if (!t) throw new Error("no box");
  await page.mouse.move(t.x + t.width / 2, t.y + t.height - 3);
  await page.mouse.down();
  await page.mouse.move(t.x + t.width / 2, t.y + t.height - 3 + 24, { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => label(page, "Write the spec")).toMatch(/10:00\s?AM.*12:00\s?PM/);
  // Esc during a drag cancels it.
  const again = await spec.boundingBox();
  if (!again) throw new Error("no box");
  await page.mouse.move(again.x + again.width / 2, again.y + 10);
  await page.mouse.down();
  await page.mouse.move(again.x + again.width / 2, again.y + 10 + 96, { steps: 4 });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  expect(await label(page, "Write the spec")).toMatch(/10:00\s?AM.*12:00\s?PM/);
  // A plain click opens the event popover (no accidental move).
  await spec.click();
  await expect(page.getByRole("dialog")).toBeVisible();
});

test("EC-DBE-25 time grid: clicking an empty slot adds a row at that half hour", async ({
  page,
}) => {
  await open(page);
  const col = column(page, "Mar 12");
  const box = await col.boundingBox();
  if (!box) throw new Error("no box");
  // 15:10 → the 15:00 slot (48 px per hour, the grid starts at 00:00).
  await page.mouse.click(box.x + 20, box.y + 15 * 48 + 8);
  await expect(page.locator(".muharrir-db-tg-event", { hasText: "3:00" }).first()).toBeVisible();
  await expect(page.getByRole("dialog")).toBeVisible(); // the new row opens its editor
});

test("EC-DBE-26 time grid: axe clean and captured in light/dark × en/ar", async ({ page }) => {
  test.setTimeout(120_000);
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const rtl of [false, true]) {
      await open(page, rtl ? "&rtl" : "");
      await settled(page);
      const results = await new AxeBuilder({ page })
        .include(".muharrir-database")
        .disableRules(["region"])
        .analyze();
      expect(
        results.violations.map(
          (v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`,
        ),
      ).toEqual([]);
      await page
        .locator(".muharrir-database")
        .first()
        .screenshot({
          path: `.screenshots/calendar-time/time-grid-${scheme}-${rtl ? "ar" : "en"}.png`,
        });
    }
  }
});
