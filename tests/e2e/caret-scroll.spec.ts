import { expect, type Page, test } from "@playwright/test";
import { caretAtEnd, docSurface } from "./helpers.ts";

/**
 * EC-BHV-21: the caret scrolls into view by the least amount, never hidden behind a sticky header, and without
 * re-centering while typing. The page names its sticky header with the standard CSS `scroll-padding-top`.
 */

const HEADER = 80;
const para = (text: string): unknown => ({ type: "paragraph", content: [{ type: "text", text }] });
const LINES = 150;

async function open(page: Page, extra = ""): Promise<void> {
  await page.setViewportSize({ width: 900, height: 600 });
  await page.goto("/");
  await expect(docSurface(page)).toBeVisible();
  if (extra) await page.addStyleTag({ content: extra });
  await page.evaluate((json) => window.__muharrir?.["doc"]?.setContent(json as never), {
    type: "doc",
    content: Array.from({ length: LINES }, (_, i) => para(`Line number ${i}`)),
  });
  await page.evaluate(() => document.fonts.ready);
}

/** A sticky host header over the page, named to the page the CSS way. */
const STICKY = `html { scroll-padding-top: ${HEADER}px; }
#host-header { position: fixed; inset-block-start: 0; inset-inline: 0; block-size: ${HEADER}px; z-index: 40; background: #ccc; }`;

async function addHeader(page: Page): Promise<void> {
  await page.evaluate(() => {
    const bar = document.createElement("div");
    bar.id = "host-header";
    document.body.append(bar);
  });
}

/** Put the caret in line `n` and the page where line `n` is `at` px from the top of the window. */
async function placeCaret(page: Page, n: number, at: number): Promise<void> {
  await page.evaluate(
    ([line, y]) => {
      const e = window.__muharrir?.["doc"];
      const view = e?.tiptap.view;
      if (!e || !view) throw new Error("no editor");
      let pos = 1;
      for (let i = 0; i < (line as number); i++) pos += view.state.doc.child(i).nodeSize;
      view.focus();
      e.tiptap.commands.setTextSelection(pos + 2);
      const p = view.dom.children[line as number];
      if (!p) throw new Error("no line");
      window.scrollBy(0, p.getBoundingClientRect().top - (y as number));
    },
    [n, at] as const,
  );
  await page.waitForTimeout(200);
}

/** One key press, then wait until the editor has synced the selection and scrolled. */
async function press(page: Page, key: string): Promise<void> {
  await page.keyboard.press(key);
  await page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
  await page.waitForTimeout(100);
}

/** The distance between two neighboring lines: the most a one-line move may scroll. */
const pitch = (page: Page): Promise<number> =>
  page.evaluate(() => {
    const kids = window.__muharrir?.["doc"]?.tiptap.view.dom.children;
    const a = kids?.[10]?.getBoundingClientRect();
    const b = kids?.[11]?.getBoundingClientRect();
    return a && b ? b.top - a.top : 30;
  });

const state = (page: Page): Promise<{ top: number; bottom: number; y: number; line: number }> =>
  page.evaluate(() => {
    const view = window.__muharrir?.["doc"]?.tiptap.view;
    if (!view) throw new Error("no view");
    const c = view.coordsAtPos(view.state.selection.head);
    return { top: c.top, bottom: c.bottom, y: window.scrollY, line: c.bottom - c.top };
  });

test("EC-BHV-21 EC-SEL-20 moving up under a sticky header scrolls just enough to keep the caret below it, one line at a time", async ({
  page,
}) => {
  await open(page, STICKY);
  await addHeader(page);
  await placeCaret(page, 60, 200);
  const start = await state(page);
  const trail: number[] = [];
  for (let i = 0; i < 12; i++) {
    await press(page, "ArrowUp");
    const s = await state(page);
    // Never behind the header.
    expect(s.top, `press ${i}`).toBeGreaterThanOrEqual(HEADER - 0.5);
    trail.push(s.y);
  }
  const linePitch = await pitch(page);
  // 12 lines up from 200 px: the caret reached the header's edge and the page moved after that, line by line.
  const moved = (trail.at(-1) ?? 0) - start.y;
  expect(moved).toBeLessThan(0);
  for (let i = 1; i < trail.length; i++)
    expect(
      Math.abs((trail[i] as number) - (trail[i - 1] as number)),
      `step ${i}`,
    ).toBeLessThanOrEqual(linePitch + 1);
  // It stays close to the header (the least scroll), never re-centered in the window.
  const end = await state(page);
  expect(end.top).toBeLessThan(HEADER + 5 + (await pitch(page)) * 2);
});

test("EC-BHV-21 typing and Enter at the window's foot move the page by at most the new line, and a typed letter by nothing", async ({
  page,
}) => {
  await open(page, STICKY);
  await addHeader(page);
  await placeCaret(page, 20, 520);
  await caretAtEnd(docSurface(page).locator("p").nth(20)); // on macOS the End key only scrolls
  const before = await state(page);
  await page.keyboard.type("letters typed on one line", { delay: 10 });
  expect((await state(page)).y).toBe(before.y);
  let last = (await state(page)).y;
  for (let i = 0; i < 10; i++) {
    await press(page, "Enter");
    const s = await state(page);
    expect(s.bottom, `Enter ${i}`).toBeLessThanOrEqual(600 - 5 + 0.5);
    expect(s.y - last, `Enter ${i}`).toBeGreaterThanOrEqual(0);
    expect(s.y - last, `Enter ${i}`).toBeLessThanOrEqual((await pitch(page)) + 1);
    last = s.y;
  }
});

test("EC-BHV-21 inside a scrolling panel the panel scrolls, by the least amount, and the page stays put", async ({
  page,
}) => {
  await open(page, ".pg-doc { overflow: auto; block-size: 320px; }");
  const panel = page.locator(".pg-doc");
  await expect(panel).toBeVisible();
  const scrollable = await panel.evaluate((el) => el.scrollHeight > el.clientHeight);
  expect(scrollable).toBe(true);
  await page.evaluate(() => {
    const e = window.__muharrir?.["doc"];
    e?.tiptap.view.focus();
    e?.tiptap.commands.setTextSelection(2);
  });
  await page.evaluate(() =>
    window.__muharrir?.["doc"]?.tiptap.view.dom.closest(".pg-doc")?.scrollTo(0, 0),
  );
  await page.waitForTimeout(200); // as in placeCaret: the focus and its scrolling are over
  const read = (): Promise<{
    scroll: number;
    page: number;
    top: number;
    bottom: number;
    line: number;
    boxTop: number;
    boxBottom: number;
  }> =>
    page.evaluate(() => {
      const view = window.__muharrir?.["doc"]?.tiptap.view;
      const box = view?.dom.closest(".pg-doc");
      if (!view || !box) throw new Error("no view");
      const c = view.coordsAtPos(view.state.selection.head);
      const r = box.getBoundingClientRect();
      return {
        scroll: box.scrollTop,
        page: window.scrollY,
        top: c.top,
        bottom: c.bottom,
        line: c.bottom - c.top,
        boxTop: r.top,
        boxBottom: r.bottom,
      };
    });
  const first = await read();
  let last = first.scroll;
  for (let i = 0; i < 40; i++) {
    await press(page, "ArrowDown");
    const s = await read();
    expect(s.bottom, `down ${i}`).toBeLessThanOrEqual(s.boxBottom + 0.5);
    expect(s.scroll - last, `down ${i}`).toBeLessThanOrEqual((await pitch(page)) + 1);
    last = s.scroll;
  }
  const end = await read();
  expect(end.scroll).toBeGreaterThan(first.scroll);
  expect(end.page).toBe(first.page);
  for (let i = 0; i < 6; i++) {
    await press(page, "ArrowUp");
    const s = await read();
    expect(s.top, `up ${i}`).toBeGreaterThanOrEqual(s.boxTop - 0.5);
  }
});

/**
 * EC-BHV-22: what is on screen does not move when content above it grows (an image that finishes loading, a remote
 * edit, an AI insertion). The browser's own scroll anchoring does it, so the editor must not turn it off.
 */
async function lineTop(page: Page, n: number): Promise<number> {
  return page.evaluate((i) => {
    const el = window.__muharrir?.["doc"]?.tiptap.view.dom.children[i];
    if (!el) throw new Error("no line");
    return el.getBoundingClientRect().top;
  }, n);
}

async function viewing(page: Page, n: number): Promise<number> {
  await open(page);
  await page.evaluate((i) => {
    const el = window.__muharrir?.["doc"]?.tiptap.view.dom.children[i];
    if (!el) throw new Error("no line");
    window.scrollBy(0, el.getBoundingClientRect().top - 220);
  }, n);
  await page.waitForTimeout(150);
  return lineTop(page, n);
}

test("EC-BHV-22 a block above the window growing (an image loading) does not move what is on screen", async ({
  page,
  browserName,
}) => {
  test.skip(
    browserName === "webkit",
    "Safari has no scroll anchoring; verified in Chromium and Firefox only",
  );
  const before = await viewing(page, 80);
  await page.evaluate(() => {
    const el = window.__muharrir?.["doc"]?.tiptap.view.dom.children[5];
    if (el instanceof HTMLElement) el.style.minBlockSize = "600px";
  });
  await page.waitForTimeout(150);
  expect(Math.abs((await lineTop(page, 80)) - before)).toBeLessThanOrEqual(1);
});

test("EC-BHV-22 text inserted above the window by another editor or an AI run does not move what is on screen", async ({
  page,
  browserName,
}) => {
  test.skip(
    browserName === "webkit",
    "Safari has no scroll anchoring; verified in Chromium and Firefox only",
  );
  const before = await viewing(page, 80);
  await page.evaluate(() => {
    window.__muharrir?.["doc"]?.tiptap.commands.insertContentAt(
      1,
      Array.from({ length: 12 }, (_, i) => ({
        type: "paragraph",
        content: [{ type: "text", text: `Inserted above ${i}` }],
      })),
    );
  });
  await page.waitForTimeout(150);
  // The same line, now twelve lines further into the document.
  expect(Math.abs((await lineTop(page, 92)) - before)).toBeLessThanOrEqual(1);
  expect(await page.evaluate(() => getComputedStyle(document.body).overflowAnchor)).not.toBe(
    "none",
  );
});
