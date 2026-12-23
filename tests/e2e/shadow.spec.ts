import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { settled } from "./helpers.ts";

test.beforeEach(({ browserName }) => {
  test.skip(
    browserName !== "chromium",
    "Shadow DOM is verified in Chromium only (docs/internals/platforms.md §7)",
  );
});

const surface = (page: Page) => page.locator(".muharrir-prose[contenteditable=true]");

async function open(page: Page): Promise<void> {
  await page.goto("/shadow.html");
  await expect(surface(page)).toBeVisible();
}

/** Computed value of a property of an element INSIDE the shadow tree. */
const style = (page: Page, selector: string, prop: string): Promise<string> =>
  page
    .locator(selector)
    .first()
    .evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop);

test("EC-SHD-01 the editor lives in an open shadow root, immune to a hostile page stylesheet", async ({
  page,
}) => {
  await open(page);
  expect(
    await page.locator("[data-muharrir-shadow-host]").evaluate((host) => host.shadowRoot !== null),
  ).toBe(true);
  // The page forces `font-size: 11px !important` on h1/p/button and a red monospace everywhere: none of it applies inside.
  expect(Number.parseFloat(await style(page, ".muharrir-prose h1", "font-size"))).toBeGreaterThan(
    20,
  );
  expect(await style(page, ".muharrir-prose h1", "font-family")).not.toContain("monospace");
  expect(await style(page, ".muharrir-prose p", "color")).not.toBe("rgb(200, 0, 0)");
  // …and Muharrir's own CSS does not leak out (the outside paragraph keeps the hostile page's look only).
  expect(await page.locator("#outside").evaluate((el) => getComputedStyle(el).fontSize)).toBe(
    "11px",
  );
});

test("EC-SHD-02 typing, shortcuts and toolbar buttons work through the shadow boundary", async ({
  page,
}) => {
  await open(page);
  await surface(page).locator("p").first().click();
  await page.keyboard.press("End");
  await page.keyboard.type(" typed");
  await expect(surface(page)).toContainText("typed");
  await page.keyboard.press("Enter");
  await page.keyboard.press("ControlOrMeta+b");
  await page.keyboard.type("strong");
  const bold = page.locator(".muharrir-toolbar").getByRole("button", { name: /^Bold/ });
  await expect(bold).toHaveAttribute("aria-pressed", "true");
  await bold.click();
  await expect(bold).toHaveAttribute("aria-pressed", "false");
  // Roving focus inside the toolbar uses the shadow tree's own active element.
  await bold.focus();
  await page.keyboard.press("ArrowRight");
  await expect(
    page.locator(".muharrir-toolbar").getByRole("button", { name: /^Italic/ }),
  ).toBeFocused();
});

test("EC-SHD-03 the bubble toolbar mounts inside the shadow tree and sits on the selection's first line", async ({
  page,
}) => {
  await open(page);
  const paragraph = surface(page).locator("p").nth(1);
  await paragraph.click();
  // Select the paragraph as a DOM range inside the shadow root (chained Home / Shift+End chords race the engine's
  // view of the selection), then wait until the engine has observed it.
  const text = await paragraph.evaluate((el) => {
    const root = el.getRootNode() as ShadowRoot;
    const range = el.ownerDocument.createRange();
    range.selectNodeContents(el);
    const selection =
      (root as unknown as { getSelection?: () => Selection }).getSelection?.() ??
      el.ownerDocument.defaultView?.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    return el.textContent ?? "";
  });
  await expect
    .poll(() => page.evaluate(() => window.__muharrir?.["doc"]?.selection.get().text))
    .toBe(text);
  const bubble = page.locator(".muharrir-bubble");
  await expect(bubble).toBeVisible();
  await settled(page);
  expect(
    await bubble.evaluate((el) => el.getRootNode() instanceof ShadowRoot),
    "overlays share the editor's tree",
  ).toBe(true);
  const [b, line] = await Promise.all([
    bubble.evaluate((el) => el.getBoundingClientRect().toJSON() as DOMRect),
    page.locator("[data-muharrir-shadow-host]").evaluate((hostEl) => {
      const host = hostEl.shadowRoot;
      const sel =
        (host as unknown as { getSelection?: () => Selection }).getSelection?.() ??
        window.getSelection();
      const r = sel?.getRangeAt(0).getClientRects()[0];
      return r ? ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom } as DOMRect) : null;
    }),
  ]);
  expect(line).not.toBeNull();
  if (line) {
    // Above the first line, horizontally overlapping the selection (ground truth from the DOM range).
    expect(b.bottom).toBeLessThanOrEqual(line.top + 1);
    expect(b.right).toBeGreaterThan(line.left);
    expect(b.left).toBeLessThan(line.right);
    expect(line.top - b.bottom).toBeLessThan(24);
  }
});

test("EC-SHD-04 slash menu and link popover open in the tree and survive clicks inside them", async ({
  page,
}) => {
  await open(page);
  await surface(page).locator("p").nth(1).click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/head");
  const menu = page.locator(".muharrir-slash");
  await expect(menu).toBeVisible();
  await page.getByRole("option", { name: /Heading 2/ }).click();
  await expect(menu).toHaveCount(0);
  await page.keyboard.type("From slash");
  await expect(surface(page).locator("h2")).toContainText("From slash");

  await surface(page).locator("p").first().click();
  await page.keyboard.press("Home");
  await page.keyboard.press("Shift+End");
  await page.keyboard.press("ControlOrMeta+k");
  const input = page.locator(".muharrir-popover input").first();
  await expect(input).toBeFocused();
  // A click inside the popover must not count as an "outside" click (events are retargeted to the host).
  await input.click();
  await expect(page.locator(".muharrir-popover")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".muharrir-popover")).toHaveCount(0);
});

test("EC-SHD-02 a table column is resized by its border and by key inside the shadow tree", async ({
  page,
}) => {
  await open(page);
  await surface(page).getByText("Second paragraph").click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/table");
  await page.getByRole("option", { name: "Table", exact: true }).first().click();
  const cell = surface(page).locator("table tr").first().locator("th,td").first();
  await cell.click();
  const width = async (): Promise<number> => (await cell.boundingBox())?.width ?? 0;
  const start = await width();
  await page.keyboard.press("Alt+ArrowRight");
  await expect.poll(width).toBeGreaterThan(start + 6);
  const b = await cell.boundingBox();
  if (!b) throw new Error("no cell");
  const wide = await width();
  await page.mouse.move(b.x + b.width - 1, b.y + b.height / 2);
  await expect(surface(page)).toHaveAttribute("data-col-resize", "");
  await page.mouse.down();
  await page.mouse.move(b.x + b.width + 60, b.y + b.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect.poll(width).toBeGreaterThan(wide + 40);
});

test("EC-SHD-05 axe is clean across the shadow boundary", async ({ page }) => {
  await open(page);
  await settled(page);
  const results = await new AxeBuilder({ page }).disableRules(["region"]).analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.target}`)).toEqual([]);
});
