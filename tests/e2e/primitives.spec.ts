import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { settled } from "./helpers.ts";

const tooltip = (page: Page) => page.getByRole("tooltip");

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 700 });
  await page.goto("/primitives.html");
  await expect(page.getByRole("button", { name: "B", exact: true })).toBeVisible();
});

test("EC-PRM-01 Tooltip: hover delay, hoverable, dismissible, described-by, never on press", async ({
  page,
}) => {
  const bold = page.getByRole("button", { name: "B", exact: true });
  await bold.hover();
  await expect(tooltip(page)).toHaveCount(0); // not before the delay
  await expect(tooltip(page)).toContainText("Bold");
  await expect(tooltip(page)).toContainText("Ctrl+B");
  const id = await tooltip(page).getAttribute("id");
  await expect(bold).toHaveAttribute("aria-describedby", id ?? "");
  // Hoverable: the pointer may move onto the tooltip without it disappearing.
  const box = await tooltip(page).boundingBox();
  if (!box) throw new Error("no tooltip box");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 });
  await page.waitForTimeout(300);
  await expect(tooltip(page)).toBeVisible();
  // Leaving hides it.
  await page.mouse.move(5, 400);
  await expect(tooltip(page)).toHaveCount(0);
  // A press dismisses it.
  await bold.hover();
  await expect(tooltip(page)).toBeVisible();
  await page.mouse.down();
  await expect(tooltip(page)).toHaveCount(0);
  await page.mouse.up();
});

test("EC-PRM-01 Tooltip: keyboard focus shows it at once, Esc dismisses it, blur hides it", async ({
  page,
}) => {
  await page.keyboard.press("Tab"); // the editor surface
  await page.keyboard.press("Escape"); // Esc then Tab leaves the editor (docs/internals/behaviors.md §2.2)
  await page.keyboard.press("Tab");
  await expect(tooltip(page)).toContainText("Bold");
  await page.keyboard.press("Escape");
  await expect(tooltip(page)).toHaveCount(0);
  await page.keyboard.press("Tab");
  await expect(tooltip(page)).toContainText("Italic");
  await page.keyboard.press("Tab");
  await expect(tooltip(page)).toHaveCount(0);
});

test("EC-PRM-02 Sheet: opens docked at the bottom with focus inside, Esc / backdrop / close close it and focus returns", async ({
  page,
}) => {
  const open = page.getByRole("button", { name: "Open sheet" });
  await open.click();
  const sheet = page.getByRole("dialog", { name: "Insert block" });
  await expect(sheet).toBeVisible();
  await settled(page);
  const box = await sheet.boundingBox();
  if (!box) throw new Error("no sheet box");
  expect(Math.round(box.y + box.height)).toBe(700); // docked to the bottom edge
  await expect(sheet.getByRole("button", { name: "Close" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(open).toBeFocused();
  await open.click();
  await page.mouse.click(400, 40); // backdrop
  await expect(sheet).toHaveCount(0);
  await open.click();
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(sheet).toHaveCount(0);
  await open.click();
  await sheet.getByRole("button", { name: "Table" }).click();
  await expect(page.getByLabel("Picked")).toHaveText("Table");
});

test("EC-PRM-02 Sheet: a long swipe down on the handle closes it, a short one snaps back", async ({
  page,
}) => {
  await page.getByRole("button", { name: "Open sheet" }).click();
  const sheet = page.getByRole("dialog", { name: "Insert block" });
  await settled(page);
  const grab = sheet.locator(".muharrir-sheet__grab");
  const g = await grab.boundingBox();
  if (!g) throw new Error("no handle");
  const cx = g.x + g.width / 2;
  await page.mouse.move(cx, g.y + 5);
  await page.mouse.down();
  await page.mouse.move(cx, g.y + 25, { steps: 5 });
  await page.mouse.up();
  await expect(sheet).toBeVisible();
  expect(await sheet.evaluate((el) => getComputedStyle(el).translate)).toMatch(/^(none|0px)/);
  await settled(page);
  const next = await grab.boundingBox();
  if (!next) throw new Error("no handle after snap back");
  const h = (await sheet.boundingBox())?.height ?? 300;
  await page.mouse.move(cx, next.y + 5);
  await page.mouse.down();
  await page.mouse.move(cx, next.y + 5 + h * 0.6, { steps: 8 });
  await page.mouse.up();
  await expect(sheet).toHaveCount(0);
});

test("EC-PRM-03 Tooltip and Sheet: axe clean, light/dark × en/ar", async ({ page }) => {
  test.setTimeout(90_000);
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const rtl of [false, true]) {
      await page.goto(`/primitives.html${rtl ? "?rtl" : ""}`);
      await page.getByRole("button", { name: "B", exact: true }).hover();
      await expect(tooltip(page)).toBeVisible();
      await settled(page);
      const bad = await new AxeBuilder({ page }).disableRules(["region"]).analyze();
      expect(bad.violations.map((v) => v.id)).toEqual([]);
      await page.mouse.move(5, 400);
      await page.getByRole("button", { name: rtl ? "Open sheet" : "Open sheet" }).click();
      await settled(page);
      await page.screenshot({
        path: `.screenshots/primitives/sheet-${scheme}-${rtl ? "ar" : "en"}.png`,
      });
      const sheet = await new AxeBuilder({ page }).disableRules(["region"]).analyze();
      expect(sheet.violations.map((v) => v.id)).toEqual([]);
    }
  }
});
