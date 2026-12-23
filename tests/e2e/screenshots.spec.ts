import { mkdirSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { bubble, caretAtEnd, docSurface, settled } from "./helpers.ts";

// Design-review artifacts (not pixel assertions): `.screenshots/overview/*.png`.
const dir = ".screenshots/overview";
mkdirSync(dir, { recursive: true });

for (const theme of ["light", "dark"] as const) {
  for (const lang of ["en", "ar"] as const) {
    test(`screenshot ${theme}/${lang}`, async ({ page }) => {
      await page.setViewportSize({ width: 1100, height: 1000 });
      await page.goto("/");
      await page.getByLabel("Theme").selectOption(theme);
      await page.getByLabel("Language").selectOption(lang);
      await expect(docSurface(page)).toBeVisible();
      await page.screenshot({ path: `${dir}/page-${theme}-${lang}.png`, fullPage: true });
    });
  }
}

test("screenshot selection toolbar + link popover", async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 760 });
  await page.goto("/");
  await docSurface(page)
    .getByText("selection toolbar")
    .dblclick({ position: { x: 6, y: 8 } });
  await expect(bubble(page)).toBeVisible();
  await page.screenshot({
    path: `${dir}/bubble.png`,
    clip: { x: 150, y: 40, width: 800, height: 380 },
  });
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByLabel("Link URL").fill("https://example.com");
  await page.screenshot({
    path: `${dir}/link-popover.png`,
    clip: { x: 150, y: 40, width: 800, height: 380 },
  });
});

// Slash menu, block handle + menu, find bar (light/dark, LTR/RTL).
for (const theme of ["light", "dark"] as const) {
  for (const lang of ["en", "ar"] as const) {
    test(`screenshot interaction UI ${theme}/${lang}`, async ({ page }) => {
      await page.setViewportSize({ width: 1100, height: 900 });
      await page.goto("/");
      await page.getByLabel("Theme").selectOption(theme);
      await page.getByLabel("Language").selectOption(lang);
      const surface = docSurface(page);
      await expect(surface).toBeVisible();
      await caretAtEnd(surface.locator("p").first());
      await expect
        .poll(() =>
          page.evaluate(
            () => window.__muharrir?.["doc"]?.tiptap.state.selection.$from.parentOffset,
          ),
        )
        .toBe(
          await surface
            .locator("p")
            .first()
            .evaluate((el) => el.textContent?.length ?? 0),
        );
      await page.keyboard.press("Enter");
      await page.keyboard.type("/");
      await expect(page.getByRole("listbox")).toBeVisible();
      await settled(page);
      await page.screenshot({ path: `${dir}/slash-${theme}-${lang}.png` });
      await page.keyboard.press("Escape");
      await page.keyboard.press("ControlOrMeta+/");
      await expect(page.getByRole("menu")).toBeVisible();
      await settled(page);
      await page.screenshot({ path: `${dir}/block-menu-${theme}-${lang}.png` });
      await page.keyboard.press("Escape");
      await expect(page.getByRole("menu")).toHaveCount(0);
      await expect(surface).toBeFocused();
      await page.keyboard.press("ControlOrMeta+f");
      await expect(page.getByRole("search")).toBeVisible();
      await settled(page);
      await page.screenshot({ path: `${dir}/find-${theme}-${lang}.png` });
    });
  }
}
