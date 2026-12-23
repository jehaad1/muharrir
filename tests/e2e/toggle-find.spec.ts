import { expect, type Page, test } from "@playwright/test";
import { docSurface } from "./helpers.ts";

/** What the document editor's selection is inside, read from the engine (never from a platform-specific key chord). */
const where = (page: Page) =>
  page.evaluate(() => {
    const e = window.__muharrir?.["doc"];
    if (!e) throw new Error("no editor");
    const { $from } = e.tiptap.state.selection;
    const inBody = Array.from(
      { length: $from.depth + 1 },
      (_, d) => $from.node(d).type.name,
    ).includes("toggleContent");
    return { text: $from.parent.textContent, parent: $from.parent.type.name, inBody };
  });
const hidden = (page: Page) => docSurface(page).getByText("Hidden until you open it.");
const summary = (page: Page) => docSurface(page).getByText("A collapsible section");

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await expect(summary(page)).toBeVisible();
});

test("EC-CON-03 a closed toggle: ArrowDown from its summary skips the hidden body and ArrowRight at the end does not open it", async ({
  page,
}) => {
  await expect(hidden(page)).toBeHidden();
  await summary(page).click();
  await page.keyboard.press("End");
  await page.keyboard.press("ArrowRight"); // documented: does not open the toggle
  await expect(hidden(page)).toBeHidden();
  const after = await where(page);
  expect(after.inBody).toBe(false);
  await summary(page).click();
  await page.keyboard.press("End");
  await page.keyboard.press("ArrowDown");
  // The native move reaches the engine asynchronously: wait for the caret to actually leave the summary.
  await expect.poll(async () => (await where(page)).parent).not.toBe("toggleSummary");
  const landed = await where(page);
  expect(landed.inBody).toBe(false); // moved on to the next visible block, not into the hidden body
  expect(landed.text).not.toContain("Hidden until");
  await expect(hidden(page)).toBeHidden();
});

test("EC-CON-04 / EC-FND-18 a find hit inside the closed toggle opens it and is visible; closing the bar keeps the hit selected", async ({
  page,
}) => {
  await expect(hidden(page)).toBeHidden();
  await docSurface(page).locator("p").first().click();
  await page.keyboard.press("ControlOrMeta+f");
  const find = page.getByRole("search", { name: "Find" });
  await find.getByRole("searchbox").fill("Hidden until");
  await expect(find).toContainText("1 of 1");
  await find.getByRole("searchbox").press("Enter");
  await expect(hidden(page)).toBeVisible();
  await find.getByRole("searchbox").press("Escape");
  await expect(find).toHaveCount(0);
  await expect(hidden(page)).toBeVisible(); // the selection is inside: it stays open
  expect((await where(page)).inBody).toBe(true);
  await expect
    .poll(() => page.evaluate(() => window.getSelection()?.toString()))
    .toBe("Hidden until");
});

test("EC-CON-04 a hit that is closed again after the session when the selection moved elsewhere", async ({
  page,
}) => {
  await docSurface(page).locator("p").first().click();
  await page.keyboard.press("ControlOrMeta+f");
  const find = page.getByRole("search", { name: "Find" });
  await find.getByRole("searchbox").fill("Hidden until");
  await expect(find).toContainText("1 of 1"); // the query is applied after a short debounce
  await find.getByRole("searchbox").press("Enter");
  await expect(hidden(page)).toBeVisible();
  // The caret moves elsewhere while the bar is still open (set through the engine: the bar overlaps the first block).
  await page.evaluate(() => window.__muharrir?.["doc"]?.selection.set(2));
  await find.getByRole("searchbox").press("Escape");
  await expect(find).toHaveCount(0);
  await expect(hidden(page)).toBeHidden();
});
