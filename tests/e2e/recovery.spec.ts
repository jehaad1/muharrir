import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { docSurface, settled } from "./helpers.ts";

test("EC-STO crash recovery: unsaved edits are offered after a reload; Restore is one undo step; Dismiss forgets", async ({
  page,
}) => {
  await page.goto("/?journal=1");
  const surface = docSurface(page);
  await surface.locator("p").first().click();
  await page.keyboard.press("End");
  await page.keyboard.type(" RECOVER-ME");
  await page.waitForTimeout(1400); // change scheduler (400 ms) + journal idle (200 ms) + margin
  await page.reload();
  const banner = page.locator(".muharrir-banner[data-kind='recovery']");
  await expect(banner).toBeVisible();
  await expect(surface).not.toContainText("RECOVER-ME"); // never auto-applied
  await settled(page);
  const { violations } = await new AxeBuilder({ page }).disableRules(["region"]).analyze();
  expect(violations.map((v) => v.id)).toEqual([]);
  await banner.getByRole("button", { name: "Restore" }).click();
  await expect(surface).toContainText("RECOVER-ME");
  await expect(banner).toHaveCount(0);
  await surface.locator("p").first().click();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(surface).not.toContainText("RECOVER-ME");

  // Dismiss forgets the snapshots: a second reload finds nothing.
  await page.keyboard.press("ControlOrMeta+y");
  await page.waitForTimeout(1400);
  await page.reload();
  await page
    .locator(".muharrir-banner[data-kind='recovery']")
    .getByRole("button", { name: "Dismiss" })
    .click();
  await page.reload();
  await expect(page.locator(".muharrir-banner[data-kind='recovery']")).toHaveCount(0);
});

test("without ?journal nothing is written to storage", async ({ page }) => {
  await page.goto("/");
  await docSurface(page).locator("p").first().click();
  await page.keyboard.type("x");
  await page.waitForTimeout(900);
  expect(await page.evaluate(() => Object.keys(window.localStorage))).toEqual([]);
});
