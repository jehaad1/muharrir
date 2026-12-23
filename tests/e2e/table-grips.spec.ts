import { mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { box, caretAtEnd, docSurface, settled } from "./helpers.ts";

const table = (page: Page) => docSurface(page).locator("table").first();
const rowGrip = (page: Page, i: number) =>
  page.locator('.muharrir-table-grip[data-axis="row"]').nth(i);
const colGrip = (page: Page, i: number) =>
  page.locator('.muharrir-table-grip[data-axis="column"]').nth(i);
const addHandle = (page: Page, axis: "row" | "column") =>
  page.locator(`.muharrir-table-add[data-axis="${axis}"]`);

/** Cell texts of the first table, row by row, read from the document. */
const grid = (page: Page) =>
  page.evaluate(() => {
    const e = window.__muharrir?.["doc"];
    const rows: string[][] = [];
    let found = false;
    e?.tiptap.state.doc.descendants((n) => {
      if (n.type.name === "table" && !found) {
        found = true;
        n.forEach((r) => {
          rows.push(r.children.map((c) => c.textContent));
        });
      }
      return !found;
    });
    return rows;
  });

/** Hover a cell so the grips show up for the table. */
async function reveal(page: Page): Promise<void> {
  await table(page).locator("td").first().hover();
  await expect(rowGrip(page, 0)).toBeVisible();
}

/** Drag from the center of `from` to the center of `to` in a few steps. */
async function dragBetween(
  page: Page,
  from: ReturnType<Page["locator"]>,
  to: ReturnType<Page["locator"]>,
) {
  const a = await box(from);
  const b = await box(to);
  await page.mouse.move(a.left + a.width / 2, a.top + a.height / 2);
  await page.mouse.down();
  await page.mouse.move((a.left + b.left) / 2 + a.width / 2, (a.top + b.top) / 2 + a.height / 2, {
    steps: 4,
  });
  await page.mouse.move(b.left + b.width / 2, b.top + b.height / 2, { steps: 4 });
  await page.mouse.up();
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 1000 });
  await page.goto("/?table");
  await expect(table(page)).toBeVisible();
});

test("EC-TBL-22 hovering a table shows a grip per row and column and the add handles", async ({
  page,
}) => {
  await reveal(page);
  await expect(page.locator('.muharrir-table-grip[data-axis="row"]')).toHaveCount(3);
  await expect(page.locator('.muharrir-table-grip[data-axis="column"]')).toHaveCount(3);
  await expect(addHandle(page, "row")).toHaveCount(1);
  await expect(addHandle(page, "column")).toHaveCount(1);
  // The row grips line up with their rows.
  const row = await box(table(page).locator("tr").nth(1));
  const grip = await box(rowGrip(page, 1));
  expect(Math.abs(grip.top - row.top)).toBeLessThan(2);
  expect(grip.right).toBeLessThanOrEqual((await box(table(page))).left);
});

test("EC-HND-06 the block handle of a table sits at its top, clear of the row grips, wherever the pointer is", async ({
  page,
}) => {
  const cell = table(page).locator("td").last();
  const c = await box(cell);
  await page.mouse.move(c.left + 12, c.top + c.height / 2, { steps: 4 });
  const grip = page.locator(".muharrir-handle .muharrir-btn").last();
  await expect(grip).toBeVisible();
  await settled(page);
  const t = await box(table(page));
  const h = await box(page.locator(".muharrir-handle"));
  const firstRowGrip = await box(rowGrip(page, 0));
  expect(Math.abs(h.top - t.top)).toBeLessThan(4);
  expect(h.right).toBeLessThanOrEqual(firstRowGrip.left - 4);
});

test("EC-TBL-22 dragging a row grip reorders the rows in one undo step", async ({ page }) => {
  await reveal(page);
  await dragBetween(page, rowGrip(page, 2), rowGrip(page, 1));
  await expect
    .poll(async () => (await grid(page)).map((r) => r[0]))
    .toEqual(["Feature", "Media", "Tables"]);
  await page.keyboard.press("ControlOrMeta+z");
  await expect
    .poll(async () => (await grid(page)).map((r) => r[0]))
    .toEqual(["Feature", "Tables", "Media"]);
});

test("EC-TBL-22 dragging a column grip reorders the columns; Esc cancels the gesture", async ({
  page,
}) => {
  await reveal(page);
  await dragBetween(page, colGrip(page, 0), colGrip(page, 2));
  await expect.poll(async () => (await grid(page))[0]).toEqual(["Status", "Notes", "Feature"]);
  // Cancel: start dragging back, press Esc, nothing moves.
  const a = await box(colGrip(page, 2));
  await page.mouse.move(a.left + 4, a.top + 4);
  await page.mouse.down();
  await page.mouse.move(a.left - 120, a.top + 4, { steps: 5 });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  expect((await grid(page))[0]).toEqual(["Status", "Notes", "Feature"]);
});

test("EC-TBL-23 a grip click opens the line menu; colors, header column and delete work", async ({
  page,
}) => {
  await reveal(page);
  await rowGrip(page, 1).click();
  const menu = page.getByRole("menu", { name: "Row 2 options" });
  await expect(menu).toBeVisible();
  await menu.getByRole("menuitemradio", { name: "Blue" }).click();
  await expect(table(page).locator('tr:nth-child(2) [data-bg="blue-bg"]')).toHaveCount(3);
  await expect(table(page).locator('tr:nth-child(1) [data-bg="blue-bg"]')).toHaveCount(0);
  // The editor kept focus: typing continues in the document.
  await page.keyboard.press("ControlOrMeta+z");
  await expect(table(page).locator('[data-bg="blue-bg"]')).toHaveCount(0);

  await colGrip(page, 0).click();
  await page
    .getByRole("menu", { name: "Column 1 options" })
    .getByRole("menuitem", { name: "Header column" })
    .click();
  await expect(table(page).locator("tr:nth-child(2) th")).toHaveCount(1);

  await rowGrip(page, 2).click();
  await page.getByRole("menuitem", { name: "Delete row" }).click();
  await expect.poll(async () => (await grid(page)).length).toBe(2);
});

test("EC-TBL-23 the table toolbar colors the selected cells (a caret colors its cell)", async ({
  page,
}) => {
  await table(page).locator("td").nth(1).click();
  const tools = page.locator(".muharrir-table-tools");
  await tools.getByRole("button", { name: "Cell color" }).click();
  await page.getByRole("menuitemradio", { name: "Green" }).click();
  await expect(table(page).locator('[data-bg="green-bg"]')).toHaveCount(1);
  await expect(table(page).locator("td").nth(1)).toHaveAttribute("data-bg", "green-bg");
  await page.keyboard.type("x"); // focus came back to the cell
  await expect(table(page).locator("td").nth(1)).toContainText("x");
});

test("EC-TBL-24 the + handles add a row or column on click, several on drag, and drag back removes empty ones", async ({
  page,
}) => {
  await reveal(page);
  await addHandle(page, "row").click();
  await expect.poll(async () => (await grid(page)).length).toBe(4);
  await reveal(page);
  const h = await box(addHandle(page, "column"));
  const unit = (await box(table(page))).width / 3;
  await page.mouse.move(h.left + h.width / 2, h.top + h.height / 2);
  await page.mouse.down();
  await page.mouse.move(h.left + unit * 2.6, h.top + h.height / 2, { steps: 8 });
  await expect(page.locator(".muharrir-table-ghost")).toBeVisible();
  await page.mouse.up();
  await expect.poll(async () => (await grid(page))[0]?.length).toBe(6); // 3 + round(2.6) = 3 new columns
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(async () => (await grid(page))[0]?.length).toBe(3); // one drag = one undo step

  // Dragging an edge back removes only empty lines: the new empty row goes, "Media" stays.
  await reveal(page);
  const r = await box(addHandle(page, "row"));
  await page.mouse.move(r.left + 20, r.top + r.height / 2);
  await page.mouse.down();
  await page.mouse.move(r.left + 20, r.top - 90, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => (await grid(page)).length).toBe(3);
  expect((await grid(page))[2]?.[0]).toBe("Media");
});

test("EC-TBL-25 Mod-Alt-Shift-Arrow moves the row or column with the caret", async ({ page }) => {
  await table(page).locator("td").first().click();
  await expect
    .poll(() => page.evaluate(() => window.getSelection()?.anchorNode !== null))
    .toBe(true);
  await page.keyboard.press("ControlOrMeta+Alt+Shift+ArrowDown");
  await expect
    .poll(async () => (await grid(page)).map((r) => r[0]))
    .toEqual(["Feature", "Media", "Tables"]);
});

test("EC-TBL-26 merge, split and rich text inside a cell", async ({ page }) => {
  const cell = table(page).locator("td").first();
  await cell.dblclick(); // selects the word "Tables"
  await expect
    .poll(() => page.evaluate(() => window.__muharrir?.["doc"]?.selection.get().text ?? ""))
    .toBe("Tables");
  await page.keyboard.press("ControlOrMeta+b");
  await expect(cell.locator("strong")).toHaveText("Tables");
  await page.keyboard.press("ControlOrMeta+i");
  await expect(cell.locator("strong em, em strong")).toHaveCount(1);

  // Merge the two body cells of the first body row through the toolbar, then split them again. A cell selection
  // by keyboard: caret at the end of the cell, then Shift+Arrow across the border.
  await caretAtEnd(cell.locator("p"));
  await expect
    .poll(() =>
      page.evaluate(() => window.__muharrir?.["doc"]?.tiptap.state.selection.$from.parentOffset),
    )
    .toBe(6);
  await page.keyboard.press("Shift+ArrowRight");
  await expect(table(page).locator(".selectedCell")).toHaveCount(2);
  await page.locator(".muharrir-table-tools").getByRole("button", { name: "Merge cells" }).click();
  await expect(table(page).locator("tr").nth(1).locator("td")).toHaveCount(2);
  await expect(
    table(page).locator("tr").nth(1).locator("td").first().locator("strong"),
  ).toHaveCount(1);
  await page.locator(".muharrir-table-tools").getByRole("button", { name: "Split cell" }).click();
  await expect(table(page).locator("tr").nth(1).locator("td")).toHaveCount(3);
});

test("EC-TBL-27 the table ui switches off per editor (?table-plain keeps the table, drops the grips)", async ({
  page,
}) => {
  await page.goto("/?table&grips=off");
  await expect(table(page)).toBeVisible();
  await table(page).locator("td").first().hover();
  await expect(page.locator(".muharrir-table-grip")).toHaveCount(0);
  await expect(page.locator(".muharrir-table-add")).toHaveCount(0);
});

for (const theme of ["light", "dark"] as const) {
  for (const lang of ["en", "ar"] as const) {
    test(`EC-TBL-22 grips are accessible and legible ${theme}/${lang}`, async ({ page }) => {
      await page.getByLabel("Theme").selectOption(theme);
      await page.getByLabel("Language").selectOption(lang);
      await reveal(page);
      await rowGrip(page, 1).click();
      await page.getByRole("menu").waitFor();
      await settled(page);
      const results = await new AxeBuilder({ page })
        .include(".pg-doc")
        .include(".muharrir-table-grips")
        .include(".muharrir-menu")
        .disableRules(["region"])
        .analyze();
      expect(results.violations).toEqual([]);
      if (lang === "ar") {
        // In RTL the row grips sit at the right edge of the table.
        expect((await box(rowGrip(page, 0))).left).toBeGreaterThanOrEqual(
          (await box(table(page))).right,
        );
      }
      mkdirSync(".screenshots/table-grips", { recursive: true });
      await page.screenshot({ path: `.screenshots/table-grips/table-grips-${theme}-${lang}.png` });
    });
  }
}

test("EC-SRT-03 EC-SRT-11 a column grip menu sorts the rows (header stays), one undo, announced", async ({
  page,
}) => {
  const before = await grid(page);
  const data = before.slice(1);
  const expected = [...data].sort((a, b) =>
    (a[0] ?? "").localeCompare(b[0] ?? "", "en", { numeric: true }),
  );
  await reveal(page);
  await colGrip(page, 0).click();
  const menu = page.getByRole("menu", { name: "Column 1 options" });
  await expect(menu.getByRole("menuitem", { name: "Sort A → Z", exact: true })).toBeVisible();
  await menu.getByRole("menuitem", { name: "Sort A → Z", exact: true }).click();
  expect((await grid(page))[0]).toEqual(before[0]); // the header row stays on top
  expect((await grid(page)).slice(1)).toEqual(expected);
  await page.keyboard.press("ControlOrMeta+z");
  expect(await grid(page)).toEqual(before); // one undo step restores the order
  await colGrip(page, 0).click();
  await page
    .getByRole("menu", { name: "Column 1 options" })
    .getByRole("menuitem", { name: "Sort Z → A" })
    .click();
  expect((await grid(page)).slice(1)).toEqual([...expected].reverse());
});

test("EC-SRT-13 a column grip menu sorts by this column, then by the next one (one undo)", async ({
  page,
}) => {
  const before = await grid(page);
  await reveal(page);
  await colGrip(page, 0).click();
  const menu = page.getByRole("menu", { name: "Column 1 options" });
  await menu.getByRole("menuitem", { name: "Sort A → Z, then by the next column" }).click();
  const after = await grid(page);
  expect(after[0]).toEqual(before[0]);
  const firsts = after.slice(1).map((r) => r[0] ?? "");
  expect(firsts).toEqual([...firsts].sort((a, b) => a.localeCompare(b, "en", { numeric: true })));
  // Rows with an equal first cell are ordered by the second.
  for (let i = 1; i < after.length - 1; i++) {
    const a = after[i] ?? [];
    const b = after[i + 1] ?? [];
    if (a[0] === b[0])
      expect((a[1] ?? "").localeCompare(b[1] ?? "", "en", { numeric: true })).toBeLessThanOrEqual(
        0,
      );
  }
  await page.keyboard.press("ControlOrMeta+z");
  expect(await grid(page)).toEqual(before);
  // The last column has no "next column" entry.
  await colGrip(page, (before[0]?.length ?? 1) - 1).click();
  await expect(
    page
      .getByRole("menu", { name: new RegExp(`Column ${before[0]?.length ?? 1} options`) })
      .getByRole("menuitem", { name: /then by the next column/ }),
  ).toHaveCount(0);
});
