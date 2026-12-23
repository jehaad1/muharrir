import { mkdirSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { box, docSurface, settled } from "./helpers.ts";

/**
 * EC-LNK-12: the link popover next to the viewport's edges, inside a table cell, and in a right-to-left page. It is a
 * portal anchored to the selected words: it flips and shifts to stay inside the window, never covers what it edits, and
 * its start edge lines up with the selection's start in the page's own direction.
 */

test.use({ deviceScaleFactor: 2 });
const dir = ".screenshots/link-popover";
mkdirSync(dir, { recursive: true });

const WORDS = "alpha beta gamma delta";
const AR_WORDS = "مرحبا بكم في المحرر";
const para = (text: string): unknown => ({
  type: "paragraph",
  content: [{ type: "text", text }],
});
const cell = (text: string): unknown => ({ type: "tableCell", content: [para(text)] });

async function open(
  page: Page,
  content: unknown[],
  opts: { lang?: "en" | "ar"; theme?: "light" | "dark"; width?: number; height?: number } = {},
): Promise<void> {
  await page.setViewportSize({ width: opts.width ?? 700, height: opts.height ?? 520 });
  await page.goto("/");
  await page.getByLabel("Theme").selectOption(opts.theme ?? "light");
  await page.getByLabel("Language").selectOption(opts.lang ?? "en");
  await expect(docSurface(page)).toBeVisible();
  await page.evaluate((json) => window.__muharrir?.["doc"]?.setContent(json as never), {
    type: "doc",
    content,
  });
  await page.evaluate(() => document.fonts.ready);
}

/** Select the whole text of the n-th text block that has `text`, then open the link popover with the keyboard. */
async function openPopover(page: Page, text: string): Promise<Rect> {
  const sel = await page.evaluate((needle) => {
    const e = window.__muharrir?.["doc"];
    const view = e?.tiptap.view;
    if (!e || !view) throw new Error("no editor");
    let hit: { from: number; to: number } | null = null;
    view.state.doc.descendants((node, pos) => {
      if (hit || !node.isText || !node.text) return;
      const at = node.text.indexOf(needle);
      if (at >= 0) hit = { from: pos + at, to: pos + at + needle.length };
    });
    if (!hit) throw new Error(`no text ${needle}`);
    view.focus();
    e.tiptap.commands.setTextSelection(hit);
    // Taken now: once the popover's field has focus the page's selection is the field's.
    const r = window.getSelection()?.getRangeAt(0).getClientRects()[0];
    if (!r) throw new Error("no selection rectangle");
    return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
  }, text);
  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.locator(".muharrir-popover")).toBeVisible();
  await settled(page);
  return sel;
}

interface Rect {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

interface Geometry {
  readonly pop: Rect;
  readonly sel: Rect;
  /** The selection toolbar that stays up beside the popover, when there is one. */
  readonly bubble: Rect | null;
  readonly view: { width: number; height: number };
}

async function geometry(page: Page, sel: Rect): Promise<Geometry> {
  const pop = await box(page.locator(".muharrir-popover"));
  const view = await page.evaluate(() => ({
    width: window.visualViewport?.width ?? window.innerWidth,
    height: window.visualViewport?.height ?? window.innerHeight,
  }));
  const bubble =
    (await page.locator(".muharrir-bubble").count()) > 0
      ? await box(page.locator(".muharrir-bubble"))
      : null;
  return { pop, sel, bubble, view };
}

/** Inside the window with the positioner's 8 px of room, and clear of the words it edits. */
function expectPlaced(g: Geometry): void {
  expect(g.pop.left).toBeGreaterThanOrEqual(7.5);
  expect(g.pop.top).toBeGreaterThanOrEqual(7.5);
  expect(g.pop.right).toBeLessThanOrEqual(g.view.width - 7.5);
  expect(g.pop.bottom).toBeLessThanOrEqual(g.view.height - 7.5);
  const below = g.pop.top >= g.sel.bottom - 0.5;
  const above = g.pop.bottom <= g.sel.top + 0.5;
  expect(below || above, "the popover covers the selected words").toBe(true);
  if (g.bubble) {
    const apart = g.pop.top >= g.bubble.bottom - 0.5 || g.pop.bottom <= g.bubble.top + 0.5;
    expect(apart, "the popover covers the selection toolbar").toBe(true);
  }
}

test("EC-LNK-12 beside the right edge of the window the popover shifts in, and stays under the words", async ({
  page,
}) => {
  await open(page, [para(WORDS)]);
  await page.addStyleTag({ content: ".muharrir-prose p { text-align: end; }" });
  const sel = await openPopover(page, "delta");
  const g = await geometry(page, sel);
  // The words sit at the right end of the line, so a popover starting at them would run off the window.
  expect(g.sel.right).toBeGreaterThan(g.view.width - 120);
  expect(g.pop.left).toBeLessThan(g.sel.left);
  expectPlaced(g);
  expect(g.pop.top).toBeGreaterThanOrEqual(g.sel.bottom - 0.5);
  expect(g.pop.top - g.sel.bottom).toBeLessThan(24);
  await page.screenshot({ path: `${dir}/popover-right-edge-light-en.png` });
});

test("EC-LNK-12 beside the left edge of the window it opens under the words, from their start", async ({
  page,
}) => {
  await open(page, [para(WORDS)]);
  const sel = await openPopover(page, "alpha");
  const g = await geometry(page, sel);
  expectPlaced(g);
  expect(Math.abs(g.pop.left - g.sel.left)).toBeLessThan(2);
});

test("EC-LNK-12 near the bottom of the window it flips above the words", async ({ page }) => {
  await open(page, [para(WORDS), ...Array.from({ length: 40 }, () => para("filler"))], {
    height: 390,
  });
  // The first line sits just above the window's bottom edge, with no room under it for the popover (whatever the
  // toolbar's height above it: the window is cut to the line, not the other way round).
  const first = await docSurface(page).locator("p").first().boundingBox();
  if (!first) throw new Error("no first line");
  await page.setViewportSize({ width: 700, height: Math.round(first.y + first.height + 28) });
  await page.evaluate(() => window.scrollTo(0, 0));
  const sel = await openPopover(page, "beta");
  const g = await geometry(page, sel);
  expectPlaced(g);
  expect(g.pop.bottom).toBeLessThanOrEqual(g.sel.top + 0.5);
  // The selection toolbar sits above the words: the popover goes above both, with only a gap between.
  expect(g.bubble).not.toBeNull();
  expect(g.bubble ? g.bubble.top - g.pop.bottom : 99).toBeLessThan(16);
  await page.screenshot({ path: `${dir}/popover-bottom-edge-light-en.png` });
});

test("EC-LNK-12 inside a table cell the popover is not clipped by the table and keeps to the window", async ({
  page,
}) => {
  const row = (a: string, b: string, c: string): unknown => ({
    type: "tableRow",
    content: [cell(a), cell(b), cell(c)],
  });
  await open(page, [
    {
      type: "table",
      content: [
        row("one", "two", "three"),
        row("four", "five", WORDS),
        row("six", "seven", "eight"),
      ],
    },
    para("after the table"),
  ]);
  const sel = await openPopover(page, "delta");
  const g = await geometry(page, sel);
  expectPlaced(g);
  const rect = await box(page.locator(".muharrir-popover"));
  // Wide enough to hold its field and buttons (not squeezed into the cell's width), and not inside the table's box.
  expect(rect.width).toBeGreaterThan(200);
  const insideTable = await page
    .locator(".muharrir-popover")
    .evaluate((pop) => !!pop.closest("table, .tableWrapper"));
  expect(insideTable).toBe(false);
});

for (const theme of ["light", "dark"] as const) {
  test(`EC-LNK-12 in a right-to-left page (${theme}) it opens from the words' start edge, on the right`, async ({
    page,
  }) => {
    await open(page, [para(AR_WORDS), para("نص آخر")], { lang: "ar", theme });
    const sel = await openPopover(page, "بكم");
    const g = await geometry(page, sel);
    expectPlaced(g);
    // Start in right-to-left is the right edge: the popover hangs from there when it has room, and reads right to left.
    expect(Math.abs(g.pop.right - g.sel.right)).toBeLessThan(2);
    const popDir = await page
      .locator(".muharrir-popover")
      .evaluate((el) => getComputedStyle(el).direction);
    expect(popDir).toBe("rtl");
    // The address is a URL: always left to right, with the placeholder at its left.
    const field = page.locator(".muharrir-popover input[type=url]");
    expect(await field.evaluate((el) => getComputedStyle(el).direction)).toBe("ltr");
    await page.screenshot({ path: `${dir}/popover-${theme}-ar.png` });
  });
}

test("EC-LNK-12 in a right-to-left page at the left edge the popover shifts in, and stays inside", async ({
  page,
}) => {
  await open(page, [para(AR_WORDS)], { lang: "ar" });
  await page.addStyleTag({ content: ".muharrir-prose p { text-align: end; }" });
  const sel = await openPopover(page, "المحرر");
  const g = await geometry(page, sel);
  expect(g.sel.left).toBeLessThan(150);
  expectPlaced(g);
  await page.screenshot({ path: `${dir}/popover-left-edge-light-ar.png` });
});

for (const theme of ["light", "dark"] as const) {
  test(`EC-LNK-12 screenshot: ${theme}/en popover in a table cell and at the bottom edge`, async ({
    page,
  }) => {
    const row = (a: string, b: string, c: string): unknown => ({
      type: "tableRow",
      content: [cell(a), cell(b), cell(c)],
    });
    await open(
      page,
      [
        {
          type: "table",
          content: [row("one", "two", "three"), row("four", "five", WORDS)],
        },
      ],
      { theme },
    );
    await openPopover(page, "delta");
    await page.screenshot({ path: `${dir}/popover-cell-${theme}-en.png` });
  });
}
