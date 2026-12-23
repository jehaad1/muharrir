import { mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { box, caretAtEnd, docSurface, settled } from "./helpers.ts";

for (const variant of ["light", "dark-rtl", "touch"] as const) {
  test.describe(`URL actions ${variant}`, () => {
    test.use({ hasTouch: variant === "touch" });
    test(`EC-EMB-11 URL actions remain accessible after the deferred paste (${variant})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: variant === "touch" ? 390 : 1000, height: 900 });
      await page.emulateMedia({ colorScheme: variant === "dark-rtl" ? "dark" : "light" });
      await page.goto("/?embed");
      if (variant === "dark-rtl") {
        await page.getByLabel("Theme").selectOption("dark");
        await page.getByLabel("Language").selectOption("ar");
      }
      await expect(docSurface(page)).toBeVisible();
      await caretAtEnd(docSurface(page).locator("p").last());
      await page.keyboard.press("Enter");
      await expect
        .poll(() =>
          page.evaluate(
            () => window.__muharrir?.["doc"]?.tiptap.state.selection.$from.parent.textContent,
          ),
        )
        .toBe("");
      await docSurface(page).evaluate((el) => {
        const data = new DataTransfer();
        data.setData("text/plain", "https://example.com/article");
        el.dispatchEvent(
          new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: data }),
        );
      });
      const menu = page.locator(".muharrir-url-menu");
      await expect(menu).toBeVisible();
      if (variant === "dark-rtl") {
        await expect(menu).toHaveAttribute("dir", "rtl");
        await expect(
          docSurface(page).locator("xpath=ancestor::*[@data-muharrir-theme][1]"),
        ).toHaveAttribute("data-muharrir-theme", "dark");
      }
      await page.evaluate(() => window.__muharrir?.["doc"]?.flush());
      await settled(page);
      if (variant === "touch") {
        const toolbar = page.locator(".muharrir-mobile-toolbar");
        await expect(toolbar).toBeVisible();
        expect((await box(menu)).bottom).toBeLessThanOrEqual((await box(toolbar)).top);
      }
      expect(
        (await new AxeBuilder({ page }).include(".muharrir-url-menu").analyze()).violations,
      ).toEqual([]);
      mkdirSync(".screenshots/url-actions-visual", { recursive: true });
      await page.screenshot({ path: `.screenshots/url-actions-visual/url-actions-${variant}.png` });
      await page.keyboard.press("ArrowDown");
      await expect(menu.locator("button").first()).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(menu).toHaveCount(0);
      await expect(docSurface(page).locator('a[href="https://example.com/article"]')).toHaveCount(
        1,
      );
    });
  });
}
