import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { bubble, caretAtEnd, docSurface, settled } from "./helpers.ts";

/**
 * Scan the page. 'region' (content outside landmarks) is the host page's concern for portalled floating surfaces
 * (they are dialog/menu/toolbar widgets, not page content), so it is only checked for the static page.
 */
const scan = async (page: import("@playwright/test").Page, overlay = false) => {
  await settled(page);
  const builder = new AxeBuilder({ page });
  if (overlay) builder.disableRules(["region"]);
  const { violations } = await builder.analyze();
  return violations.map(
    (v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`,
  );
};

for (const theme of ["light", "dark"] as const) {
  for (const lang of ["en", "ar"] as const) {
    test(`axe: no violations (${theme}, ${lang})`, async ({ page }) => {
      await page.goto("/");
      await page.getByLabel("Theme").selectOption(theme);
      await page.getByLabel("Language").selectOption(lang);
      await expect(docSurface(page)).toBeVisible();
      expect(await scan(page)).toEqual([]);
    });
  }
}

test("axe: no violations with the selection toolbar, link popover and heading menu open", async ({
  page,
}) => {
  await page.goto("/");
  await docSurface(page)
    .getByText("selection toolbar")
    .dblclick({ position: { x: 6, y: 8 } });
  await expect(bubble(page)).toBeVisible();
  expect(await scan(page, true)).toEqual([]);
  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.getByLabel("Link URL")).toBeVisible();
  expect(await scan(page, true)).toEqual([]);
  await page.keyboard.press("Escape");
  await page
    .getByRole("button", { name: /Text|Heading/ })
    .first()
    .click();
  await expect(page.getByRole("menu")).toBeVisible();
  expect(await scan(page, true)).toEqual([]);
});

for (const theme of ["light", "dark"] as const) {
  for (const lang of ["en", "ar"] as const) {
    test(`axe: no violations with slash menu, block menu and find bar open (${theme}, ${lang})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1200, height: 1000 });
      await page.goto("/");
      await page.getByLabel("Theme").selectOption(theme);
      await page.getByLabel("Language").selectOption(lang);
      const surface = docSurface(page);
      await expect(surface).toBeVisible();
      // Slash menu.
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
      expect(await scan(page, true)).toEqual([]);
      await page.keyboard.press("Escape");
      // Block menu (keyboard path).
      await page.keyboard.press("ControlOrMeta+/");
      await expect(page.getByRole("menu")).toBeVisible();
      expect(await scan(page, true)).toEqual([]);
      await page.locator("#muharrir-menu-duplicate").hover();
      expect(await scan(page, true)).toEqual([]);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("menu")).toHaveCount(0);
      await expect(surface).toBeFocused();
      // Find bar.
      await page.keyboard.press("ControlOrMeta+f");
      await expect(page.getByRole("search")).toBeVisible();
      expect(await scan(page, true)).toEqual([]);
    });
  }
}
