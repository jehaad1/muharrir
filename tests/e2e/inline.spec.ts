import { mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { caretAtEnd, docSurface, settled } from "./helpers.ts";

const list = (page: Page) =>
  page.getByRole("listbox", { name: /Mention someone|Emoji|اذكر|إيموجي/ });

async function newLine(page: Page): Promise<void> {
  // A DOM caret at the end of the last block (a click can land on a layout that is still settling).
  await caretAtEnd(
    docSurface(page)
      .locator("p", { hasText: /The end\.|Mixed/ })
      .last(),
  );
  await page.keyboard.press("Enter");
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 1000 });
  await page.goto("/");
  await expect(docSurface(page)).toBeVisible();
});

test("N-32 @ opens people/page results; Enter inserts a mention chip and the caret continues after it", async ({
  page,
}) => {
  await newLine(page);
  await page.keyboard.type("@ada");
  await expect(list(page).getByRole("option", { name: /Ada Lovelace/ })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(docSurface(page).locator("a.muharrir-mention")).toHaveText("@Ada Lovelace");
  await page.keyboard.type("hello");
  await expect(docSurface(page)).toContainText("@Ada Lovelace hello");
});

test("EC-DAT-03 @tomorrow previews a date before commit; Enter inserts it; unknown words offer nothing", async ({
  page,
}) => {
  await newLine(page);
  await page.keyboard.type("@tomorrow");
  const option = list(page).getByRole("option").first();
  await expect(option).toContainText("tomorrow");
  await page.keyboard.press("Enter");
  await expect(docSurface(page).locator("time.muharrir-date")).toHaveCount(1);
  await page.keyboard.type(" and @zzzzqq");
  await expect(list(page)).toHaveCount(0);
});

test("the emoji menu names each emoji in the language of the editor", async ({ page }) => {
  await page.getByLabel("Language").selectOption("ar");
  await newLine(page);
  await page.keyboard.type(":rock");
  await expect(list(page).getByRole("option", { name: "صاروخ" })).toBeVisible();
});

test("N-34 : searches emoji by name; Enter inserts; :tada: converts as you type; times stay text", async ({
  page,
}) => {
  await newLine(page);
  await page.keyboard.type(":rock");
  await expect(list(page).getByRole("option", { name: /rocket/ })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(docSurface(page).locator(".muharrir-emoji")).toHaveText("🚀");
  await page.keyboard.type(" :tada:");
  await expect(docSurface(page).locator(".muharrir-emoji")).toHaveCount(2);
  await page.keyboard.type(" at 10:30: ok");
  await expect(docSurface(page)).toContainText("10:30: ok");
  await expect(docSurface(page).locator(".muharrir-emoji")).toHaveCount(2);
});

test("Esc closes the menu and keeps what was typed", async ({ page }) => {
  await newLine(page);
  await page.keyboard.type("@gra");
  await expect(list(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(list(page)).toHaveCount(0);
  await expect(docSurface(page)).toContainText("@gra");
});

for (const theme of ["light", "dark"] as const) {
  for (const lang of ["en", "ar"] as const) {
    test(`N-32 inline atoms are accessible ${theme}/${lang}`, async ({ page }) => {
      await page.getByLabel("Theme").selectOption(theme);
      await page.getByLabel("Language").selectOption(lang);
      await newLine(page);
      await page.keyboard.type(lang === "ar" ? "@ليلى" : "@ada");
      // The menu opens a beat after the key (its chunk loads on first use): Enter before it would split the line.
      await expect(list(page)).toBeVisible();
      await page.keyboard.press("Enter");
      await page.keyboard.type(" ");
      await page.keyboard.type("@");
      await page.keyboard.type(lang === "ar" ? "غدا" : "tomorrow");
      await expect(list(page)).toBeVisible();
      await page.keyboard.press("Enter");
      await page.keyboard.type(" :tad");
      await expect(list(page)).toBeVisible();
      await page.keyboard.press("Enter");
      await expect(docSurface(page).locator(".muharrir-emoji")).toHaveCount(1);
      await page.keyboard.type(" @gra");
      await expect(list(page)).toBeVisible();
      await settled(page);
      const results = await new AxeBuilder({ page }).include(".pg-doc").analyze();
      expect(results.violations).toEqual([]);
      mkdirSync(".screenshots/inline", { recursive: true });
      await page.screenshot({
        path: `.screenshots/inline/inline-${theme}-${lang}.png`,
        fullPage: true,
      });
    });
  }
}
