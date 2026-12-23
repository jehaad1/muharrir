import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { settled } from "./helpers.ts";

const surface = (page: Page) => page.locator(".muharrir-prose[contenteditable=true]");

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 900 });
  await page.goto("/workspace.html");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(surface(page)).toBeVisible();
});

test("EC-REC-01 the one-file workspace autosaves, builds an outline and survives a reload", async ({
  page,
}) => {
  await surface(page).locator("h1").click();
  await page.keyboard.press("End");
  await page.keyboard.type(", draft");
  await expect(page.getByLabel("Autosave")).toContainText(/Saved \d/);
  await expect(page.getByLabel("Outline")).toContainText("Untitled page, draft");
  await page.reload();
  await expect(surface(page).locator("h1")).toContainText(", draft");
});

test("EC-REC-01 Arabic and dark mode toggles reach the editor; axe stays clean", async ({
  page,
}) => {
  await page.getByRole("button", { name: "العربية" }).click();
  await page.getByRole("button", { name: /Theme/ }).click();
  await expect(page.locator(".workspace")).toHaveAttribute("dir", "rtl");
  await expect(page.locator(".muharrir-root").first()).toHaveAttribute(
    "data-muharrir-theme",
    "dark",
  );
  await settled(page);
  const results = await new AxeBuilder({ page }).disableRules(["region"]).analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.target}`)).toEqual([]);
});

test("EC-REC-01 export to Word and import the same file back", async ({ page }) => {
  await surface(page).locator("p").first().click();
  await page.keyboard.press("End");
  await page.keyboard.type(" round trip");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Export .docx" }).click(),
  ]);
  expect(download.suggestedFilename()).toBe("page.docx");
  const path = await download.path();
  expect(readFileSync(path).length).toBeGreaterThan(1500);
  await surface(page).locator("p").first().click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Delete");
  await page.getByLabel("Import .docx").setInputFiles(path);
  await expect(surface(page)).toContainText("round trip");
  await expect(surface(page).locator("h1")).toContainText("Untitled page");
});
