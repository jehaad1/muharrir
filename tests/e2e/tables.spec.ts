import { mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { box, docSurface, settled } from "./helpers.ts";

const table = (page: Page) => docSurface(page).locator("table").first();
const cells = (page: Page) => table(page).locator("tr").first().locator("th,td");
const tools = (page: Page) => page.locator(".muharrir-table-tools");

/** `colwidth` of the first row's cells and the row/column counts, read from the document. */
const shape = (page: Page) =>
  page.evaluate(() => {
    const e = window.__muharrir?.["doc"];
    let out: { rows: number; cols: number; widths: (number[] | null)[] } | null = null;
    e?.tiptap.state.doc.descendants((n) => {
      if (n.type.name === "table" && !out) {
        const first = n.firstChild;
        const widths: (number[] | null)[] = [];
        first?.forEach((c) => {
          widths.push((c.attrs["colwidth"] as number[] | null) ?? null);
        });
        out = { rows: n.childCount, cols: first?.childCount ?? 0, widths };
      }
      return !out;
    });
    return out;
  });

/** Drag the inline-end border of the first cell by `dx` physical px. */
async function dragBorder(page: Page, dx: number, rtl: boolean): Promise<void> {
  const r = await box(cells(page).first());
  const x = rtl ? r.left + 1 : r.right - 1;
  const y = r.top + r.height / 2;
  await page.mouse.move(x, y);
  await expect(docSurface(page)).toHaveAttribute("data-col-resize", "");
  await page.mouse.down();
  await page.mouse.move(x + dx / 2, y, { steps: 4 });
  await page.mouse.move(x + dx, y, { steps: 4 });
  await page.mouse.up();
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 1000 });
  await page.goto("/?table");
  await expect(table(page)).toBeVisible();
});

test("EC-TBL-20 the slash menu inserts a table", async ({ page }) => {
  await docSurface(page).getByText("The end.").click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/table");
  await page.getByRole("option", { name: "Table", exact: true }).first().click();
  await expect.poll(() => docSurface(page).locator("table").count()).toBe(2);
});

test("EC-TBL-20 table tools appear with the caret in a cell and add a row", async ({ page }) => {
  await cells(page).first().click();
  await expect(tools(page)).toBeVisible();
  const before = (await shape(page))?.rows ?? 0;
  await tools(page).getByRole("button", { name: "Insert row below" }).click();
  await expect.poll(async () => (await shape(page))?.rows).toBe(before + 1);
  await page.keyboard.type("typed");
  await expect(docSurface(page)).toContainText("typed"); // focus stayed in the editor
});

test("EC-TBL-07 Tab walks the cells and adds a row at the end", async ({ page }) => {
  const before = (await shape(page))?.rows ?? 0;
  await table(page).locator("tr").last().locator("td").last().click();
  await page.keyboard.press("Tab");
  await expect.poll(async () => (await shape(page))?.rows).toBe(before + 1);
});

test("EC-TBL-02 dragging a column border resizes it (LTR)", async ({ page }) => {
  const start = (await box(cells(page).first())).width;
  await dragBorder(page, 80, false);
  const after = (await box(cells(page).first())).width;
  expect(after).toBeGreaterThan(start + 60);
  expect((await shape(page))?.widths[0]?.[0]).toBeGreaterThan(start + 60);
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(async () => (await shape(page))?.widths[0]).toBeNull(); // one gesture = one undo step
});

test("EC-TBL-01 dragging a column border resizes the right column in RTL", async ({ page }) => {
  await page.getByLabel("Language").selectOption("ar");
  await expect(table(page)).toBeVisible();
  const first = cells(page).first();
  const start = await box(first);
  // In RTL the first cell is on the right; its inline-end border is its LEFT edge: dragging left widens it.
  await dragBorder(page, -80, true);
  const after = await box(first);
  expect(after.width).toBeGreaterThan(start.width + 60);
  expect((await shape(page))?.widths[0]?.[0]).toBeGreaterThan(start.width + 60);
});

test("EC-TBL-20 Alt+Arrow resizes the column with the keyboard, mirrored in RTL", async ({
  page,
}) => {
  await cells(page).first().click();
  const start = (await box(cells(page).first())).width;
  await page.keyboard.press("Alt+ArrowRight");
  await expect.poll(async () => (await box(cells(page).first())).width).toBeGreaterThan(start + 6);
  await page.getByLabel("Language").selectOption("ar");
  await cells(page).first().click();
  const rtlStart = (await box(cells(page).first())).width;
  await page.keyboard.press("Alt+ArrowLeft"); // widens in RTL
  await expect
    .poll(async () => (await box(cells(page).first())).width)
    .toBeGreaterThan(rtlStart + 6);
});

test("EC-TBL-20 a resize key pressed while its code is still downloading is not lost", async ({
  page,
}) => {
  await page.route(/table-resize\.ts/, async (route) => {
    await new Promise((r) => setTimeout(r, 600));
    await route.continue();
  });
  const start = (await box(cells(page).first())).width;
  await cells(page).first().hover(); // starts the download
  await cells(page).first().click();
  await page.keyboard.press("Alt+ArrowRight");
  await page.keyboard.press("Alt+ArrowRight");
  await expect.poll(async () => (await box(cells(page).first())).width).toBeGreaterThan(start + 14);
});

test("EC-TBL-05 selecting cells shows a tint and merge/split work from the tools", async ({
  page,
}) => {
  const [a, b] = [cells(page).nth(0), cells(page).nth(1)];
  const ra = await box(a);
  const rb = await box(b);
  await page.mouse.move(ra.left + 8, ra.top + 8);
  await page.mouse.down();
  await page.mouse.move(rb.left + 8, rb.top + 8, { steps: 4 });
  await page.mouse.up();
  await expect(table(page).locator(".selectedCell")).toHaveCount(2);
  await expect(tools(page)).toBeVisible();
  await tools(page).getByRole("button", { name: "Merge cells" }).click();
  await expect(table(page).locator("tr").first().locator("th,td")).toHaveCount(2);
  await tools(page).getByRole("button", { name: "Split cell" }).click();
  await expect(table(page).locator("tr").first().locator("th,td")).toHaveCount(3);
});

test("EC-TBL-14 a wide table scrolls inside its wrapper instead of the page", async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 900 });
  await cells(page).first().click();
  for (let i = 0; i < 6; i++) await page.keyboard.press("Alt+Shift+ArrowRight");
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
});

for (const theme of ["light", "dark"] as const) {
  for (const lang of ["en", "ar"] as const) {
    test(`EC-TBL-12 table is accessible and legible ${theme}/${lang}`, async ({ page }) => {
      await page.getByLabel("Theme").selectOption(theme);
      await page.getByLabel("Language").selectOption(lang);
      await cells(page).first().click();
      await expect(tools(page)).toBeVisible();
      await settled(page);
      const results = await new AxeBuilder({ page }).include(".pg-doc").analyze();
      expect(results.violations).toEqual([]);
      mkdirSync(".screenshots/tables", { recursive: true });
      await page.screenshot({
        path: `.screenshots/tables/table-${theme}-${lang}.png`,
        fullPage: true,
      });
    });
  }
}
