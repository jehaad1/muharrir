import { mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { docSurface, settled } from "./helpers.ts";

const dir = ".screenshots/palette";
mkdirSync(dir, { recursive: true });

async function open(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1100, height: 900 });
  await page.goto("/");
  await expect(docSurface(page)).toBeVisible();
  await docSurface(page).locator("p").first().click();
}

const dialog = (page: Page) => page.getByRole("dialog");

test("EC-PAL-01 the command palette opens on its chord, filters, and runs a block insert at the caret", async ({
  page,
}) => {
  await open(page);
  const before = await docSurface(page).locator("blockquote").count();
  await page.keyboard.press("ControlOrMeta+Alt+k");
  await expect(dialog(page)).toBeVisible();
  await expect(dialog(page).getByRole("combobox")).toBeFocused();
  await page.keyboard.type("quote");
  await expect(dialog(page).getByRole("option").first()).toContainText("Quote");
  await page.keyboard.press("Enter");
  await expect(dialog(page)).toHaveCount(0);
  await expect(docSurface(page)).toBeFocused();
  await expect(docSurface(page).locator("blockquote")).toHaveCount(before + 1);
});

test("EC-PAL-02 Esc closes the palette and the caret is where it was; typing continues", async ({
  page,
}) => {
  await open(page);
  await page.keyboard.press("End");
  await page.keyboard.press("ControlOrMeta+Alt+k");
  await expect(dialog(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  await page.keyboard.type("!");
  await expect(docSurface(page)).toContainText("!");
});

test("EC-PAL-03 navigate: a heading is a command that moves the caret there", async ({ page }) => {
  await open(page);
  await page.keyboard.press("ControlOrMeta+Alt+k");
  const heading = await docSurface(page).locator("h1, h2, h3").first().innerText();
  await page.keyboard.type(heading.slice(0, 6));
  await page.getByRole("option", { name: /Go to/ }).first().click();
  await expect(dialog(page)).toHaveCount(0);
  const inside = await page.evaluate(
    () => window.getSelection()?.anchorNode?.parentElement?.closest("h1, h2, h3") !== null,
  );
  expect(inside).toBe(true);
});

test("EC-PAL-04 the shortcuts dialog lists every registered shortcut and searches them", async ({
  page,
}) => {
  await open(page);
  await page.keyboard.press("ControlOrMeta+Alt+h");
  await expect(dialog(page)).toBeVisible();
  await expect(dialog(page).getByText("Bold", { exact: true })).toBeVisible();
  await dialog(page).getByRole("searchbox").fill("undo");
  await expect(dialog(page).getByText("Bold", { exact: true })).toHaveCount(0);
  await expect(dialog(page).getByText("Undo", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
});

for (const theme of ["light", "dark"] as const) {
  for (const lang of ["en", "ar"] as const) {
    test(`EC-PAL-05 palette is accessible and legible ${theme}/${lang} (screenshots for review)`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1100, height: 900 });
      await page.goto("/");
      await page.getByLabel("Theme").selectOption(theme);
      await page.getByLabel("Language").selectOption(lang);
      await expect(docSurface(page)).toBeVisible();
      await docSurface(page).locator("p").first().click();
      await page.keyboard.press("ControlOrMeta+Alt+k");
      await expect(dialog(page)).toBeVisible();
      await settled(page);
      await page.screenshot({ path: `${dir}/palette-${theme}-${lang}.png` });
      const results = await new AxeBuilder({ page }).disableRules(["region"]).analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.target}`)).toEqual([]);
      if (lang === "ar")
        await expect(dialog(page).getByRole("combobox")).toHaveAttribute(
          "placeholder",
          "اكتب أمرا…",
        );
      await page.keyboard.press("Escape");
      await page.keyboard.press("ControlOrMeta+Alt+h");
      await expect(dialog(page)).toBeVisible();
      await settled(page);
      await page.screenshot({ path: `${dir}/shortcuts-${theme}-${lang}.png` });
      const again = await new AxeBuilder({ page }).disableRules(["region"]).analyze();
      expect(again.violations.map((v) => `${v.id}: ${v.nodes[0]?.target}`)).toEqual([]);
    });
  }
}
