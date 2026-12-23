import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { docSurface, settled } from "./helpers.ts";

const island = (page: Page) => page.locator(".pg-doc .muharrir-island").first();
const child = (page: Page) => island(page).locator("[contenteditable=true]").first();
const childText = (page: Page): Promise<string> =>
  page.evaluate(() => {
    let doc: unknown;
    window.__muharrir?.["doc"]?.tiptap.state.doc.descendants((n) => {
      if (n.type.name === "island" && !doc) doc = n.attrs["doc"];
    });
    return JSON.stringify(doc);
  });

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 1000 });
  await page.goto("/?island");
  await island(page).scrollIntoViewIfNeeded();
  await expect(child(page)).toBeVisible(); // lazy: mounts when near the viewport
});

test("EC-NST-01 EC-NST-07 EC-NST-08 the island hosts a real editor: typing persists into the parent node without a parent undo step", async ({
  page,
}) => {
  await child(page).click();
  await page.keyboard.press(process.platform === "darwin" ? "Meta+ArrowRight" : "End");
  await page.keyboard.type(" and more");
  await expect.poll(() => childText(page)).toContain("and more");
  await expect
    .poll(() => page.evaluate(() => window.__muharrir?.["doc"]?.can().undo()))
    .toBe(false); // history is isolated
  // The child has its own undo.
  await child(page).click();
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => childText(page)).not.toContain("and more");
});

test("EC-NST-05 Esc inside the child selects the island; Enter enters it again", async ({
  page,
}) => {
  await child(page).click();
  await page.keyboard.press("Escape");
  await expect(island(page)).toHaveAttribute("data-selected", "");
  await expect(docSurface(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(child(page)).toBeFocused();
});

test("EC-NST-03 arrow keys hand the caret over at the child's edges with no lost keystroke", async ({
  page,
}) => {
  await child(page).click();
  await page.keyboard.press(process.platform === "darwin" ? "Meta+ArrowRight" : "End");
  await page.keyboard.press("ArrowDown"); // at the end → parent, just after the island
  await expect(docSurface(page)).toBeFocused();
  await page.keyboard.type("Z"); // typed immediately: the hand-off was synchronous
  await expect(
    docSurface(page).locator("blockquote, p").filter({ hasText: /^Z/ }).first(),
  ).toBeVisible();
  await child(page).click();
  await page.keyboard.press(process.platform === "darwin" ? "Meta+ArrowLeft" : "Home");
  await page.keyboard.press("ArrowUp"); // at the start → parent, just before the island
  await expect(docSurface(page)).toBeFocused();
});

test("EC-NST-18 a read-only parent makes the island read-only (mode cascades down)", async ({
  page,
}) => {
  await page.evaluate(() => window.__muharrir?.["doc"]?.setMode("readOnly"));
  await expect(page.locator(".pg-doc .muharrir-island [contenteditable=true]")).toHaveCount(0);
  await page.evaluate(() => window.__muharrir?.["doc"]?.setMode("edit"));
  await expect(child(page)).toBeVisible();
});

test("EC-NST-26 islands are axe-clean (group name, nested textbox)", async ({ page }) => {
  await settled(page);
  const { violations } = await new AxeBuilder({ page })
    .include(".pg-doc")
    .disableRules(["region"])
    .analyze();
  expect(
    violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join("|")}`),
  ).toEqual([]);
});
