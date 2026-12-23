import { expect, type Locator, type Page, test } from "@playwright/test";
import { docSurface, settled } from "./helpers.ts";

const surface = (page: Page): Locator => docSurface(page);
const para = (page: Page, text: string): Locator =>
  surface(page)
    .locator("p")
    .filter({ hasText: new RegExp(`^${text}$`) })
    .first();

async function openMenuOf(page: Page, text: string): Promise<Locator> {
  await para(page, text).scrollIntoViewIfNeeded(); // the pointer only reaches what is in the window
  const box = await para(page, text).boundingBox();
  if (!box) throw new Error(`no box for ${text}`);
  await page.mouse.move(box.x + 20, box.y + box.height / 2);
  await page.mouse.move(box.x + 24, box.y + box.height / 2);
  await page.getByRole("button", { name: /Drag to move|اسحب للنقل/ }).click();
  const menu = page.getByRole("menu", { name: /Block menu|قائمة الكتلة/ });
  await expect(menu).toBeVisible();
  return menu;
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 900 });
  await page.goto("/");
  await expect(surface(page)).toBeVisible();
});

test("EC-MOD-04 lock from the block menu: typing and deleting are refused, the stripe shows, unlock restores", async ({
  page,
}) => {
  await (await openMenuOf(page, "The end."))
    .getByRole("menuitemradio", { name: "Lock block" })
    .click();
  const locked = surface(page).locator('p[data-locked="true"]', { hasText: "The end." });
  await expect(locked).toBeVisible();
  await locked.click();
  await page.keyboard.press("End");
  await page.keyboard.type("XYZ");
  await page.keyboard.press("Backspace");
  await expect(locked).toHaveText("The end.");
  // The block is not draggable or deletable from the menu any more: only copy + unlock remain.
  const menu = await openMenuOf(page, "The end.");
  await expect(menu.getByRole("menuitemradio", { name: "Delete" })).toHaveCount(0);
  await expect(menu.getByRole("menuitemradio", { name: "Unlock block" })).toBeVisible();
  await settled(page);
  await page.screenshot({ path: ".screenshots/block-lock/lock-menu-light-en.png" });
  await menu.getByRole("menuitemradio", { name: "Unlock block" }).click();
  await expect(surface(page).locator('[data-locked="true"]')).toHaveCount(0);
  await para(page, "The end.").click();
  await page.keyboard.press("End");
  await page.keyboard.type("!");
  await expect(para(page, "The end.!")).toBeVisible();
});

for (const theme of ["light", "dark"] as const) {
  for (const lang of ["en", "ar"] as const) {
    test(`EC-MOD-04 locked block stripe ${theme}/${lang} (screenshot)`, async ({ page }) => {
      await page.getByLabel("Theme").selectOption(theme);
      await page.getByLabel("Language").selectOption(lang);
      await page.evaluate(() => {
        const e = window.__muharrir?.["doc"];
        const id = e?.blocks.list({ type: "paragraph" }).at(-1)?.id;
        if (e && id) e.blocks.update(id, { attrs: { locked: true } });
      });
      await expect(surface(page).locator('[data-locked="true"]')).toHaveCount(1);
      await settled(page);
      const box = await surface(page).locator('[data-locked="true"]').boundingBox();
      if (!box) throw new Error("no locked block");
      await page.screenshot({
        path: `.screenshots/block-lock/lock-${theme}-${lang}.png`,
        clip: { x: Math.max(0, box.x - 120), y: Math.max(0, box.y - 90), width: 700, height: 190 },
      });
    });
  }
}
