import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

const live = (page: Page) => page.locator(".muharrir-lazy[data-live] [contenteditable=true]");
const row = (page: Page, i: number) => page.getByRole("textbox", { name: `Row ${i}`, exact: true });

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 700 });
  await page.goto("/lazy.html");
  await expect(row(page, 0)).toBeVisible();
});

test("EC-LAZ-01 300 rows hold zero editors until intent; a click opens exactly one with the caret at the click", async ({
  page,
}) => {
  await expect(page.locator("[contenteditable=true]")).toHaveCount(0);
  const target = row(page, 3);
  const box = await target.boundingBox();
  if (!box) throw new Error("row 3 not laid out");
  const before = box.height;
  const p = await target.locator("p").boundingBox();
  if (!p) throw new Error("no paragraph");
  // Click inside the word "Row" (≈ 10 px from the start of the text, vertically on the line).
  await page.mouse.click(p.x + 14, p.y + p.height / 2);
  await expect(live(page)).toHaveCount(1);
  await expect(page.locator("[contenteditable=true]")).toHaveCount(1);
  await page.keyboard.type("X");
  // The caret landed at the click point (inside "Row"), not at the end of the line.
  await expect(live(page)).toContainText(/^R.?X?.*click to edit$/);
  expect(await live(page).innerText()).not.toMatch(/editX$/);
  // No layout shift: the live row is as tall as the static one was.
  const after = await page.locator(".muharrir-lazy[data-live]").boundingBox();
  expect(Math.abs((after?.height ?? 0) - before)).toBeLessThanOrEqual(1);
});

test("EC-LAZ-02 typing a printable key on the focused preview opens the editor and keeps that first keystroke", async ({
  page,
}) => {
  await row(page, 5).focus();
  await expect(live(page)).toHaveCount(0); // focus alone does not open it (no Tab trap)
  await page.keyboard.press("Z");
  await expect(live(page)).toHaveCount(1);
  await expect(live(page)).toContainText("Z");
});

test("EC-LAZ-03 blur commits the document once and returns to the static view; Esc hands focus back without reopening", async ({
  page,
}) => {
  await row(page, 1).click();
  await expect(live(page)).toHaveCount(1);
  await page.keyboard.press("End");
  await page.keyboard.type(" edited");
  await page.getByRole("button", { name: "After the list" }).click();
  await expect(live(page)).toHaveCount(0);
  await expect(page.getByLabel("Commits")).toHaveText("1");
  await expect(row(page, 1)).toContainText("edited");

  await row(page, 2).press("Enter");
  await expect(live(page)).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(live(page)).toHaveCount(0);
  await expect(row(page, 2)).toBeFocused();
  await expect(page.getByLabel("Commits")).toHaveText("1"); // nothing changed: nothing committed
});

test("EC-LAZ-04 the page is accessible with a live editor among static rows", async ({ page }) => {
  await row(page, 0).click();
  await expect(live(page)).toHaveCount(1);
  const results = await new AxeBuilder({ page }).disableRules(["region"]).include("main").analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.target}`)).toEqual([]);
});
