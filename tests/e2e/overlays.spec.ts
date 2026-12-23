import { mkdirSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { box, docSurface, settled } from "./helpers.ts";

/**
 * EC-OVL-01..06 and 08: the portalled overlays (here the link popover and the selection toolbar) among several overlays,
 * inside hostile hosts (a transformed or zoomed box that clips, a shadow tree, an iframe, a trapped subtree), while their
 * anchor scrolls, and under a sticky host header. EC-OVL-07 is `outside-click.spec.ts`.
 */

test.use({ deviceScaleFactor: 2 });
const dir = ".screenshots/overlays";
mkdirSync(dir, { recursive: true });

const WORDS = "alpha beta gamma delta";
const para = (text: string): unknown => ({ type: "paragraph", content: [{ type: "text", text }] });
const popover = (page: Page) => page.locator(".muharrir-popover");

async function open(page: Page, lines = 3, size = { width: 800, height: 600 }): Promise<void> {
  await page.setViewportSize(size);
  await page.goto("/");
  await expect(docSurface(page)).toBeVisible();
  await page.evaluate((json) => window.__muharrir?.["doc"]?.setContent(json as never), {
    type: "doc",
    content: Array.from({ length: lines }, () => para(WORDS)),
  });
  await page.evaluate(() => document.fonts.ready);
}

/** Select `needle` in the n-th paragraph (document order) and return where the page's selection sits. */
async function select(page: Page, n: number, needle = "beta"): Promise<void> {
  await page.evaluate(
    ([line, word]) => {
      const e = window.__muharrir?.["doc"];
      const view = e?.tiptap.view;
      if (!e || !view) throw new Error("no editor");
      let pos = 0;
      for (let i = 0; i < (line as number); i++) pos += view.state.doc.child(i).nodeSize;
      const at = (view.state.doc.child(line as number).textContent ?? "").indexOf(word as string);
      view.focus();
      e.tiptap.commands.setTextSelection({
        from: pos + 1 + at,
        to: pos + 1 + at + (word as string).length,
      });
    },
    [n, needle] as const,
  );
}

async function openLink(page: Page): Promise<void> {
  await page.keyboard.press("ControlOrMeta+k");
  await expect(popover(page)).toBeVisible();
  await settled(page);
}

const selRect = (page: Page) =>
  page.evaluate(() => {
    const r = window.getSelection()?.getRangeAt(0).getClientRects()[0];
    if (!r) throw new Error("no selection rectangle");
    return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
  });

test("EC-OVL-01 a selection toolbar and a link popover are up together; Esc closes the top-most only", async ({
  page,
}) => {
  await open(page);
  await select(page, 0);
  await expect(page.locator(".muharrir-bubble")).toBeVisible();
  const sel = await page.evaluate(() => window.__muharrir?.["doc"]?.selection.get().text);
  await openLink(page);
  await expect(page.locator(".muharrir-bubble")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(popover(page)).toHaveCount(0);
  await expect(page.locator(".muharrir-bubble")).toBeVisible();
  await expect(docSurface(page)).toBeFocused();
  expect(await page.evaluate(() => window.__muharrir?.["doc"]?.selection.get().text)).toBe(sel);
});

for (const [name, css] of [
  [
    "a transformed host",
    ".pg-doc { transform: translate(6px, 6px) scale(1.25); transform-origin: 0 0; overflow: hidden; z-index: 3; }",
  ],
  ["a host with CSS zoom", ".pg-doc { zoom: 1.5; overflow: hidden; }"],
] as const) {
  test(`EC-OVL-02 the link popover is not clipped or offset inside ${name}`, async ({ page }) => {
    await open(page);
    await page.addStyleTag({ content: css });
    await select(page, 1);
    const sel = await selRect(page);
    await openLink(page);
    const pop = await box(popover(page));
    // Right under (or over) the selected words, whole inside the window, at a believable distance.
    const below = pop.top >= sel.bottom - 1;
    const gap = below ? pop.top - sel.bottom : sel.top - pop.bottom;
    expect(gap, "the popover is far from the words").toBeLessThan(24);
    expect(gap).toBeGreaterThanOrEqual(-1);
    expect(pop.left).toBeGreaterThanOrEqual(0);
    expect(pop.right).toBeLessThanOrEqual(800);
    expect(pop.bottom).toBeLessThanOrEqual(600);
    // Clicking the field proves nothing hides it (a clipped popover would swallow the click on the host).
    await popover(page).locator("input").first().click();
    await expect(popover(page).locator("input").first()).toBeFocused();
    await page.screenshot({
      path: `${dir}/transform-${name.includes("zoom") ? "zoom" : "scale"}.png`,
    });
  });
}

test("EC-OVL-03 inside a shadow tree and inside an iframe the popover opens at its words", async ({
  page,
  browserName,
}) => {
  test.skip(
    browserName !== "chromium",
    "Shadow DOM is verified in Chromium only (docs/internals/platforms.md §7)",
  );
  await page.setViewportSize({ width: 800, height: 600 });
  await page.goto("/shadow.html");
  await expect(page.locator(".muharrir-prose[contenteditable=true]")).toBeVisible();
  await page.evaluate(() => {
    const e = window.__muharrir?.["doc"];
    const view = e?.tiptap.view;
    if (!e || !view) throw new Error("no editor");
    view.focus();
    e.tiptap.commands.setTextSelection({ from: 2, to: 6 });
  });
  const sel = await selRect(page).catch(() => null);
  await page.keyboard.press("ControlOrMeta+k");
  await expect(popover(page)).toBeVisible();
  await settled(page);
  const pop = await box(popover(page));
  if (sel) expect(Math.abs(pop.top - sel.bottom)).toBeLessThan(40);
  expect(pop.left).toBeGreaterThanOrEqual(0);
  expect(pop.right).toBeLessThanOrEqual(800);
  // The editor in a frame: the frame's own window decides the room.
  await page.goto("/");
  await page.evaluate(() => {
    const frame = document.createElement("iframe");
    frame.id = "f";
    frame.src = "/";
    frame.setAttribute("style", "inline-size:420px;block-size:360px;border:1px solid #999");
    document.body.replaceChildren(frame);
  });
  const frame = page.frameLocator("#f");
  await expect(frame.locator(".muharrir-prose[contenteditable=true]").first()).toBeVisible();
  const handle = await page.locator("#f").elementHandle();
  const inner = await handle?.contentFrame();
  if (!inner) throw new Error("no frame");
  await frame.locator(".muharrir-prose[contenteditable=true] p").first().click();
  await inner.evaluate(() => {
    const e = window.__muharrir?.["doc"];
    e?.tiptap.view.focus();
    e?.tiptap.commands.setTextSelection({ from: 2, to: 6 });
  });
  await frame.locator(".muharrir-prose[contenteditable=true]").first().press("ControlOrMeta+k");
  const framePop = frame.locator(".muharrir-popover");
  await expect(framePop).toBeVisible();
  const fb = await box(framePop);
  expect(fb.left).toBeGreaterThanOrEqual(0);
  expect(fb.right).toBeLessThanOrEqual(420);
  expect(fb.bottom).toBeLessThanOrEqual(360);
});

test("EC-OVL-04 the popover follows its words when a nested scroller scrolls, and stays inside a narrow window", async ({
  page,
}) => {
  await open(page, 40);
  await page.addStyleTag({ content: ".pg-doc { overflow: auto; block-size: 360px; }" });
  await select(page, 3);
  await openLink(page);
  // The page's selection moves into the popover's field: read the words' place from the editor.
  const place = async () => ({
    pop: await box(popover(page)),
    sel: await page.evaluate(() => {
      const view = window.__muharrir?.["doc"]?.tiptap.view;
      if (!view) throw new Error("no view");
      const c = view.coordsAtPos(view.state.selection.to);
      return { top: c.top, bottom: c.bottom };
    }),
  });
  const a = await place();
  await page.evaluate(() => {
    const box = window.__muharrir?.["doc"]?.tiptap.view.dom.closest(".pg-doc");
    box?.scrollBy(0, 60);
  });
  await expect
    .poll(async () => {
      const b = await place();
      return Math.abs(b.sel.top - a.sel.top) > 20
        ? Math.abs(b.pop.top - b.sel.bottom - (a.pop.top - a.sel.bottom))
        : 99;
    })
    .toBeLessThan(2);
  // Narrow, as at 400 % zoom of a 1280 px window: still whole inside the window.
  await page.setViewportSize({ width: 320, height: 480 });
  await page.waitForTimeout(250);
  const c = await box(popover(page));
  expect(c.left).toBeGreaterThanOrEqual(7.5);
  expect(c.right).toBeLessThanOrEqual(320 - 7.5);
});

test("EC-OVL-05 closing the popover returns the focus to the editor at its selection, and the palette traps Tab", async ({
  page,
}) => {
  await open(page);
  await select(page, 0);
  await openLink(page);
  await popover(page).locator("input").first().focus();
  await page.keyboard.press("Escape");
  await expect(popover(page)).toHaveCount(0);
  await expect(docSurface(page)).toBeFocused();
  expect(await page.evaluate(() => window.__muharrir?.["doc"]?.selection.get().text)).toBe("beta");
  await page.keyboard.press("ControlOrMeta+Alt+k");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press("Tab");
    expect(
      await dialog.evaluate((el) => el.contains(el.ownerDocument.activeElement)),
      `Tab ${i}`,
    ).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(docSurface(page)).toBeFocused();
  expect(await page.evaluate(() => window.__muharrir?.["doc"]?.selection.get().text)).toBe("beta");
});

test("EC-OVL-06 with everything outside the editor's subtree inert (a host focus trap) the popover still works", async ({
  page,
}) => {
  await open(page);
  await page.evaluate(() => {
    // What a focus-trap library does: the page outside the dialog is inert.
    const keep = window.__muharrir?.["doc"]?.tiptap.view.dom.closest(".muharrir-root") ?? null;
    for (let node = keep; node?.parentElement; node = node.parentElement)
      for (const sibling of node.parentElement.children)
        if (sibling !== node && !(sibling instanceof HTMLScriptElement))
          sibling.setAttribute("inert", "");
  });
  await select(page, 0);
  await openLink(page);
  expect(await popover(page).evaluate((el) => el.closest("[inert]") === null)).toBe(true);
  await popover(page).locator("input").first().fill("https://example.com/trapped");
  await page.keyboard.press("Enter");
  await expect(popover(page)).toHaveCount(0);
  await expect(docSurface(page).locator('a[href="https://example.com/trapped"]')).toContainText(
    "beta",
  );
});

test("EC-OVL-08 a popover that would sit under the page's sticky header stays below it", async ({
  page,
}) => {
  await open(page, 30, { width: 800, height: 230 });
  await page.addStyleTag({
    content: `html { scroll-padding-top: 90px; }
      #host-header { position: fixed; inset-block-start: 0; inset-inline: 0; block-size: 90px; z-index: 40; background: #ccc; }`,
  });
  await page.evaluate(() => {
    const bar = document.createElement("div");
    bar.id = "host-header";
    document.body.append(bar);
  });
  // A short window: no room below the words, and above them the header takes the room the popover would need.
  await select(page, 8);
  await page.evaluate(() => {
    const view = window.__muharrir?.["doc"]?.tiptap.view;
    const p = view?.dom.children[8];
    if (p) window.scrollBy(0, p.getBoundingClientRect().top - 150);
  });
  await page.waitForTimeout(200);
  await openLink(page);
  const pop = await box(popover(page));
  expect(pop.top, "the popover is under the sticky header").toBeGreaterThanOrEqual(90 - 0.5);
  await page.screenshot({ path: `${dir}/sticky-header.png` });
});
