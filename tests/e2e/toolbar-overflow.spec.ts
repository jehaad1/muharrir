import { expect, type Locator, type Page, test } from "@playwright/test";
import { docSurface } from "./helpers.ts";

/**
 * The fixed toolbar never wraps (EC-TLB-01..02): what does not fit collapses into a trailing "more" button. The input
 * focus ring and the swatch marker (EC-TLB-03, EC-TLB-04) are drawn once and calmly.
 */

const toolbar = (page: Page): Locator => page.locator(".pg-doc .muharrir-toolbar").first();
const visibleButtons = (page: Page): Locator =>
  toolbar(page).locator("button:not([data-overflow]):not([hidden]):not([data-overflow] button)");
const bar = (page: Page): Locator =>
  visibleButtons(page).and(page.locator(":not(.muharrir-toolbar-more)"));
const more = (page: Page): Locator => toolbar(page).locator(".muharrir-toolbar-more");

/** Resize the editor's column (not the browser) so the toolbar has exactly `width` px. */
async function setWidth(page: Page, width: number): Promise<void> {
  await page
    .locator(".pg-doc .muharrir-root")
    .first()
    .evaluate((root, w) => {
      if (root instanceof HTMLElement) {
        root.style.inlineSize = `${w}px`;
        root.style.maxInlineSize = `${w}px`;
      }
    }, width);
  await page.waitForTimeout(350);
}

async function open(page: Page, lang?: "ar"): Promise<void> {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto("/");
  await expect(docSurface(page)).toBeVisible();
  if (lang === "ar") await page.getByLabel("Language").selectOption("ar");
  await expect(toolbar(page)).toBeVisible();
}

/** Every button's box sits on the toolbar's one row. */
async function oneRow(
  page: Page,
): Promise<{ rows: number; leadingSep: boolean; trailingSep: boolean; doubled: boolean }> {
  return toolbar(page).evaluate((bar) => {
    const kids = [...bar.children].filter(
      (el) => !el.hasAttribute("data-overflow") && !el.hasAttribute("hidden"),
    ) as HTMLElement[];
    const tops = new Set(
      kids.map((el) =>
        Math.round((el.getBoundingClientRect().top + el.getBoundingClientRect().height / 2) / 6),
      ),
    );
    const isSep = (el: HTMLElement): boolean => el.classList.contains("muharrir-toolbar-sep");
    const real = kids.filter((el) => !el.classList.contains("muharrir-toolbar-more"));
    return {
      rows: tops.size,
      leadingSep: real[0] ? isSep(real[0]) : false,
      trailingSep: real.at(-1) ? isSep(real.at(-1) as HTMLElement) : false,
      doubled: real.some((el, i) => i > 0 && isSep(el) && isSep(real[i - 1] as HTMLElement)),
    };
  });
}

for (const lang of [undefined, "ar"] as const) {
  test(`EC-TLB-01 the toolbar never wraps: it collapses into "more" at every width (${lang ?? "en"})`, async ({
    page,
  }) => {
    await open(page, lang);
    await setWidth(page, 1100);
    await expect(more(page)).toBeHidden();
    const full = await bar(page).count();
    let previous = full;
    for (const width of [900, 700, 600, 480, 390, 320]) {
      await setWidth(page, width);
      const row = await oneRow(page);
      expect(row, `${width}px`).toEqual({
        rows: 1,
        leadingSep: false,
        trailingSep: false,
        doubled: false,
      });
      // The bar itself does not scroll sideways.
      expect(
        await toolbar(page).evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
        `${width}px`,
      ).toBe(true);
      const count = await bar(page).count();
      expect(count, `${width}px shows no more than a wider bar`).toBeLessThanOrEqual(previous);
      previous = count;
    }
    await setWidth(page, 600);
    await expect(more(page)).toBeVisible();
    await expect(more(page)).toHaveAccessibleName(lang === "ar" ? "المزيد" : "More");
    const target = await more(page).boundingBox();
    expect(target?.width).toBeGreaterThanOrEqual(44);
    await setWidth(page, 1100);
    await expect(more(page)).toBeHidden();
  });
}

test("EC-TLB-01 a collapsed item works from the more menu, in order, with its pressed state", async ({
  page,
}) => {
  await open(page);
  await setWidth(page, 330);
  await expect(more(page)).toBeVisible();
  await docSurface(page).locator("p").first().click();
  await more(page).click();
  const menu = page.locator(".muharrir-menu");
  await expect(menu).toBeVisible();
  const names = await menu.getByRole("menuitemradio").allTextContents();
  expect(names.length).toBeGreaterThan(3);
  // Collapsed from the end: the last items of the bar are in the menu, in their order (lists before the code block).
  const iBullet = names.findIndex((n) => /bullet/i.test(n));
  const iCode = names.findIndex((n) => /code block/i.test(n));
  expect(iBullet).toBeGreaterThanOrEqual(0);
  expect(iCode).toBeGreaterThan(iBullet);
  await menu.getByRole("menuitemradio", { name: /bullet/i }).click();
  await expect(menu).toHaveCount(0);
  await expect(docSurface(page).locator("ul li").first()).toBeVisible();
  await more(page).click();
  await expect(
    page.locator(".muharrir-menu").getByRole("menuitemradio", { name: /bullet/i }),
  ).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");
  await expect(more(page)).toBeFocused();
});

test("EC-TLB-02 collapsed controls are out of the tab order and the accessibility tree; arrows rove over the rest", async ({
  page,
}) => {
  await open(page);
  await setWidth(page, 330);
  await expect(more(page)).toBeVisible();
  const hidden = toolbar(page).locator("[data-overflow]");
  expect(await hidden.count()).toBeGreaterThan(2);
  for (const el of await hidden.all()) await expect(el).toBeHidden();
  const names = await visibleButtons(page).evaluateAll((els) =>
    els.map((e) => e.getAttribute("aria-label") ?? e.textContent ?? ""),
  );
  await visibleButtons(page).first().focus();
  for (let i = 1; i < names.length; i++) await page.keyboard.press("ArrowRight");
  await expect(more(page)).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(visibleButtons(page).first()).toBeFocused();
});

test("EC-TLB-03 an input in a popover shows one calm focus ring", async ({ page }) => {
  await open(page);
  await docSurface(page).locator("p").first().click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("ControlOrMeta+k");
  const input = page.locator(".muharrir-popover input").first();
  await expect(input).toBeFocused();
  const ring = await input.evaluate((el) => {
    const s = getComputedStyle(el);
    return { border: s.borderColor, shadow: s.boxShadow, outline: s.outlineStyle };
  });
  expect(ring.outline).toBe("none");
  // One ring: a single hairline shadow in the border's own color, never a gap ring plus an outer ring.
  const layers = ring.shadow.split(/,(?![^(]*\))/).filter((l) => l.trim() !== "none");
  expect(layers).toHaveLength(1);
  expect(layers[0]).toContain(ring.border);
});

test("EC-TLB-01 a collapsed menu (text color) is a row of the more menu and opens next to it", async ({
  page,
}) => {
  await open(page);
  await setWidth(page, 330);
  await expect(more(page)).toBeVisible();
  await expect(toolbar(page).getByRole("button", { name: "Text color" })).toBeHidden();
  await docSurface(page).locator("p").first().click();
  await page.keyboard.press("ControlOrMeta+a");
  await more(page).click();
  await page.locator(".muharrir-menu").getByRole("menuitemradio", { name: "Text color" }).click();
  const swatches = page.getByRole("group", { name: "Text color" });
  await expect(swatches).toBeVisible();
  // Beside the more button, not at the far start of the bar.
  const moreBox = await more(page).boundingBox();
  const menuBox = await page.locator(".muharrir-menu").last().boundingBox();
  if (!moreBox || !menuBox) throw new Error("no boxes");
  expect(Math.abs(menuBox.x - moreBox.x)).toBeLessThan(80);
  await swatches.getByRole("menuitemradio").nth(3).click();
  await expect(docSurface(page).locator("[data-color]").first()).toBeVisible();
});
