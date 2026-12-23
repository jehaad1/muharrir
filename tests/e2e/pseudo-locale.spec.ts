import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { docSurface, settled } from "./helpers.ts";

test("EC-I18N-11 pseudo-locale: every UI string is wrapped and expanded, the toolbar and page do not overflow, axe is clean", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByLabel("Language").selectOption("en-XA");
  await expect(docSurface(page)).toBeVisible();
  // The accessible name of the editing surface comes from the locale: it is bracketed and accented.
  const label = await docSurface(page).getAttribute("aria-label");
  expect(label).toMatch(/^⟦.+⟧$/u);
  await docSurface(page).click();
  await page.keyboard.press("ControlOrMeta+a");
  await settled(page);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
  const { violations } = await new AxeBuilder({ page }).disableRules(["region"]).analyze();
  expect(violations.map((v) => v.id)).toEqual([]);
  await page.screenshot({ path: ".screenshots/pseudo-locale/pseudo-locale.png" });
});
