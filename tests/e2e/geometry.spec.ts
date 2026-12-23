import { expect, type Page, test } from "@playwright/test";
import { box, bubble, docSurface, settled } from "./helpers.ts";

/**
 * Where things are drawn (docs/internals/geometry.md), measured in Chromium on `/geometry.html`: the same overlays in every host an app may
 * put the editor in. The plain page is the reference: elsewhere an overlay is as far from its words as it is there.
 */

const MOD = "ControlOrMeta";
const para = (text: string): unknown => ({ type: "paragraph", content: [{ type: "text", text }] });

async function open(page: Page, query = "", size = { width: 900, height: 700 }): Promise<void> {
  await page.setViewportSize(size);
  await page.goto(`/geometry.html?${query}`);
  await expect(docSurface(page).first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

const setDoc = (page: Page, content: unknown[]): Promise<void> =>
  page.evaluate(
    (json) => {
      window.__muharrir?.["doc"]?.setContent(json as never);
    },
    { type: "doc", content },
  );

/** Select the n-th occurrence of `word` in the document, with the editor focused. */
async function select(page: Page, word: string, n = 0, name = "doc"): Promise<void> {
  await page.evaluate(
    ([needle, index, id]) => {
      const e = window.__muharrir?.[id];
      if (!e) throw new Error("no editor");
      let left = index;
      let at = -1;
      e.tiptap.state.doc.descendants((node, pos) => {
        const i = node.isText ? (node.text ?? "").indexOf(needle) : -1;
        if (i >= 0 && at < 0 && left-- === 0) at = pos + i;
      });
      if (at < 0) throw new Error(`no ${needle}`);
      e.tiptap.view.focus();
      e.tiptap.commands.setTextSelection({ from: at, to: at + needle.length });
    },
    [word, n, name] as const,
  );
}

const selection = (
  page: Page,
): Promise<{ left: number; right: number; top: number; bottom: number }> =>
  page.evaluate(() => {
    const r = window.getSelection()?.getRangeAt(0).getClientRects()[0];
    if (!r) throw new Error("no selection rectangle");
    return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
  });

/** How far the selection toolbar and the `/` menu are from what they belong to. */
async function gaps(page: Page): Promise<{ bubble: number; menu: number; start: number }> {
  await select(page, "gamma", 4);
  await page.evaluate(() => window.__muharrir?.["doc"]?.tiptap.commands.scrollIntoView());
  await expect(bubble(page)).toBeVisible();
  await settled(page);
  const sel = await selection(page);
  const bar = await box(bubble(page));
  const above = bar.top < sel.top;
  const gap = above ? sel.top - bar.bottom : bar.top - sel.bottom;
  await select(page, "delta", 4);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/");
  const menu = page.locator(".muharrir-slash");
  await expect(menu).toBeVisible();
  await settled(page);
  const caret = await page.evaluate(() => {
    const e = window.__muharrir?.["doc"];
    if (!e) throw new Error("no editor");
    return e.tiptap.view.coordsAtPos(e.tiptap.state.selection.from - 1);
  });
  const m = await box(menu);
  const result = {
    bubble: gap,
    menu: m.top > caret.top ? m.top - caret.bottom : caret.top - m.bottom,
    start: m.left - caret.left,
  };
  await page.keyboard.press("Escape");
  await page.keyboard.press("Backspace");
  return result;
}

test("EC-POS-01 EC-POS-02 the toolbar and the menu are as near their words in every host as on a plain page", async ({
  page,
}) => {
  await open(page);
  const plain = await gaps(page);
  for (const host of ["scale", "zoom", "scroll", "dialog", "scaled-dialog", "clip"]) {
    await open(page, `host=${host}`);
    const there = await gaps(page);
    for (const key of ["bubble", "menu", "start"] as const)
      expect(Math.abs(there[key] - plain[key]), `${host}: ${key}`).toBeLessThanOrEqual(1);
  }
});

test("EC-POS-02 inside a modal dialog of the host the toolbar and the menu can be used, not only seen", async ({
  page,
}) => {
  for (const host of ["dialog", "scaled-dialog"]) {
    await open(page, `host=${host}`);
    await select(page, "beta");
    await expect(bubble(page)).toBeVisible();
    await bubble(page).getByRole("button", { name: /^Bold/ }).click();
    await expect(docSurface(page).locator("strong")).toHaveText("beta");
    await select(page, "delta");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Enter");
    await page.keyboard.type("/");
    await page.getByRole("option", { name: /^Heading 1/ }).click();
    await expect(docSurface(page).locator("h1")).toHaveCount(1);
  }
});

test("EC-POS-02 a menu that opens under a resting mouse keeps its first row chosen", async ({
  page,
}) => {
  await open(page);
  await docSurface(page).locator("p").nth(1).click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  // The mouse rests where the menu is about to be, a few rows down.
  const line = await box(docSurface(page).locator("p").nth(2));
  await page.mouse.move(line.left + 40, line.bottom + 120);
  await page.keyboard.type("/");
  const rows = page.locator(".muharrir-slash [role=option]");
  await expect(rows.first()).toBeVisible();
  await settled(page);
  await expect(rows.first()).toHaveAttribute("aria-selected", "true");
  await page.mouse.move(line.left + 44, line.bottom + 121);
  await expect(rows.first()).toHaveAttribute("aria-selected", "false");
});

test("EC-POS-03 a caret always has a usable box: empty lines, a divider, a wrapped line, both sides of a direction change", async ({
  page,
}) => {
  await open(page, "mixed");
  // What Safari does not tell about a caret comes from a chunk of its own, a moment after the editor.
  await expect
    .poll(() =>
      page.evaluate(() => {
        const at = (side: -1 | 1): number => window.__position?.caretRect(5, side).left ?? 0;
        return Math.abs(at(-1) - at(1));
      }),
    )
    .toBeGreaterThan(10);
  const boxes = await page.evaluate(() => {
    const e = window.__muharrir?.["doc"];
    const service = window.__position;
    if (!e || !service) throw new Error("no editor");
    const out: { pos: number; before: number[]; after: number[] }[] = [];
    const size = e.tiptap.state.doc.content.size;
    for (let pos = 0; pos <= size; pos++) {
      const list = (side: -1 | 1): number[] => {
        const r = service.caretRect(pos, side);
        return [r.left, r.top, r.height];
      };
      out.push({ pos, before: list(-1), after: list(1) });
    }
    return out;
  });
  expect(boxes.length).toBeGreaterThan(100);
  for (const { pos, before, after } of boxes)
    for (const at of [before, after]) {
      expect(at.every(Number.isFinite), `${pos}`).toBe(true);
      expect((at[1] ?? 0) > 0, `${pos}: top`).toBe(true);
    }
  // "one " is followed by an Arabic word: the caret before it is at the end of "one ", after it at the word's right edge.
  const turn = boxes.find((b) => b.pos === 5);
  expect(Math.abs((turn?.before[0] ?? 0) - (turn?.after[0] ?? 0))).toBeGreaterThan(10);
});

test("EC-POS-04 a selection over several blocks has its toolbar on the first line; without room above it goes below", async ({
  page,
}) => {
  await open(page, "", { width: 900, height: 700 });
  const bar = async (from: number, to: number) => {
    await page.evaluate(
      ([a, b]) => {
        const e = window.__muharrir?.["doc"];
        const doc = e?.tiptap.state.doc;
        if (!e || !doc) throw new Error("no editor");
        let start = 0;
        let end = 0;
        doc.forEach((node, offset, index) => {
          if (index === a) start = offset + 1;
          if (index === b) end = offset + node.nodeSize - 1;
        });
        e.tiptap.view.focus();
        e.tiptap.commands.setTextSelection({ from: start, to: end });
      },
      [from, to] as const,
    );
    await expect(bubble(page)).toBeVisible();
    await settled(page);
    return box(bubble(page));
  };
  const above = await bar(2, 5);
  const first = await selection(page);
  expect(above.bottom).toBeLessThanOrEqual(first.top);
  expect(first.top - above.bottom).toBeLessThan(16);
  // Scroll the first line to the very top of the window: there is no room above it any more.
  await page.evaluate(() => {
    document.body.style.paddingBlockEnd = "2000px";
  });
  await page.evaluate((y) => window.scrollBy(0, y), first.top - 10);
  await settled(page);
  await expect
    .poll(async () => (await box(bubble(page))).top - (await selection(page)).bottom)
    .toBeGreaterThanOrEqual(0);
});

for (const locale of ["en", "ar"])
  test(`EC-POS-05 a table scrolled sideways keeps its grips over their columns (${locale})`, async ({
    page,
  }) => {
    await open(page, `locale=${locale}`, { width: 700, height: 700 });
    const cell = (i: number): unknown => ({
      type: "tableCell",
      attrs: { colwidth: [180] },
      content: [para(`c${i}`)],
    });
    await setDoc(page, [
      {
        type: "table",
        content: [0, 1].map(() => ({ type: "tableRow", content: [0, 1, 2, 3, 4, 5, 6].map(cell) })),
      },
      para("after"),
    ]);
    const cells = docSurface(page).locator("td");
    await cells.nth(5).scrollIntoViewIfNeeded();
    await cells.nth(5).click();
    const scrolled = await docSurface(page)
      .locator("td")
      .nth(5)
      .evaluate((el) => {
        for (let at = el.parentElement; at; at = at.parentElement)
          if (at.scrollLeft !== 0) return at.scrollLeft;
        return 0;
      });
    expect(Math.sign(scrolled)).toBe(locale === "ar" ? -1 : 1);
    await cells.nth(5).hover();
    const td = await box(cells.nth(5));
    await expect
      .poll(async () => {
        const grips = await page.locator(".muharrir-table-grip").all();
        const mids = await Promise.all(
          grips.map(async (g) => {
            const b = await box(g);
            return (b.left + b.right) / 2;
          }),
        );
        return Math.min(...mids.map((m) => Math.abs(m - (td.left + td.right) / 2)));
      })
      .toBeLessThanOrEqual(1.5);
  });

test("EC-POS-06 under a sticky header of the app neither the caret nor the toolbar is ever covered", async ({
  page,
}) => {
  await open(page, "host=header&lines=60");
  await select(page, "alpha", 50);
  await page.evaluate(() => window.__muharrir?.["doc"]?.tiptap.commands.scrollIntoView());
  const header = page.locator(".pg-sticky");
  for (let i = 0; i < 40; i++) await page.keyboard.press("ArrowUp");
  await expect
    .poll(async () => {
      const caret = await page.evaluate(() => {
        const e = window.__muharrir?.["doc"];
        return e ? e.tiptap.view.coordsAtPos(e.tiptap.state.selection.from).top : 0;
      });
      return caret - (await box(header)).bottom;
    })
    .toBeGreaterThanOrEqual(0);
  await page.keyboard.press("Shift+End");
  await expect(bubble(page)).toBeVisible();
  await settled(page);
  expect((await box(bubble(page))).top).toBeGreaterThanOrEqual((await box(header)).bottom);
});

test("EC-POS-09 a picture that arrives late pushes the text down and the open toolbar goes with it", async ({
  page,
}) => {
  let release = (): void => undefined;
  const arrived = new Promise<void>((done) => {
    release = done;
  });
  await page.route("**/gray.svg", async (route) => {
    await arrived;
    await route.continue();
  });
  await open(page, "image");
  await select(page, "beta", 3);
  await expect(bubble(page)).toBeVisible();
  await settled(page);
  const before = await selection(page);
  const gap = async () => (await selection(page)).top - (await box(bubble(page))).bottom;
  const still = await gap();
  release();
  await expect.poll(async () => (await selection(page)).top - before.top).toBeGreaterThan(40);
  await expect.poll(async () => Math.abs((await gap()) - still)).toBeLessThanOrEqual(1);
});

test("EC-POS-10 a side panel that opens beside the editor: the handle and the open toolbar follow the text", async ({
  page,
}) => {
  await open(page);
  await select(page, "gamma", 2);
  await expect(bubble(page)).toBeVisible();
  await settled(page);
  const measure = async () => (await box(bubble(page))).left - (await selection(page)).left;
  const line = docSurface(page).locator("p").nth(2);
  await line.hover();
  const handle = page.locator(".muharrir-handle");
  await expect(handle).toBeVisible();
  const beside = async () =>
    (await line.boundingBox().then((b) => b?.x ?? 0)) - (await box(handle)).right;
  const [bar, grip] = [await measure(), await beside()];
  await page.getByTestId("host").evaluate((el) => {
    el.style.marginInlineStart = "200px";
  });
  await expect.poll(async () => Math.abs((await measure()) - bar)).toBeLessThanOrEqual(1);
  await expect.poll(async () => Math.abs((await beside()) - grip)).toBeLessThanOrEqual(1);
});

for (const locale of ["en", "ar"])
  test(`EC-POS-11 the drop line is in the gap between the blocks, at their edges, after scrolling (${locale})`, async ({
    page,
  }) => {
    await open(page, `host=scroll&locale=${locale}`);
    const item = (text: string, children: unknown[] = []): unknown => ({
      type: "listItem",
      content: [
        para(text),
        ...(children.length ? [{ type: "bulletList", content: children }] : []),
      ],
    });
    await setDoc(page, [
      ...["p1", "p2", "p3", "p4"].map(para),
      {
        type: "bulletList",
        content: [item("one", [item("inner one"), item("inner two")]), item("two")],
      },
      ...["p5", "p6", "p7", "p8", "p9"].map(para),
    ]);
    await page.getByTestId("host").evaluate((el) => {
      el.scrollTop = 120;
    });
    const block = (text: string) => docSurface(page).getByText(text, { exact: true });
    await block("p5").hover();
    const grip = page.getByRole("button", { name: /Drag to move|اسحب/ });
    await expect(grip).toBeVisible();
    await page.waitForTimeout(200);
    const g = await box(grip);
    await page.mouse.move((g.left + g.right) / 2, (g.top + g.bottom) / 2);
    await page.mouse.down();
    const target = await box(block("inner two"));
    const x = locale === "ar" ? target.right - 40 : target.left + 40;
    await page.mouse.move(x, target.top + 20, { steps: 4 });
    await page.mouse.move(x, target.top + 3, { steps: 6 });
    const line = page.locator(".muharrir-drop-indicator");
    await expect(line).toBeVisible();
    await page.waitForTimeout(100); // the line follows the pointer a frame later
    const drawn = await box(line);
    const over = await box(block("inner one"));
    const middle = (drawn.top + drawn.bottom) / 2;
    expect(middle).toBeGreaterThanOrEqual(over.bottom - 1);
    expect(middle).toBeLessThanOrEqual(target.top + 1);
    // From edge to edge of the item's own column, in either direction.
    expect(Math.abs(drawn.left - target.left)).toBeLessThanOrEqual(1);
    expect(Math.abs(drawn.right - target.right)).toBeLessThanOrEqual(1);
    await page.keyboard.press("Escape");
    await page.mouse.up();
  });

test("EC-BHV-14 the box drawn to select blocks follows the pointer in a right-to-left page", async ({
  page,
}) => {
  await open(page, "locale=ar");
  const frame = await box(page.locator(".muharrir-editor-body").first());
  const lines = docSurface(page).locator("p");
  const [first, third] = [await box(lines.first()), await box(lines.nth(2))];
  // From the empty side of the frame, over three lines.
  const from = { x: frame.left + 12, y: first.top + 2 };
  const to = { x: first.right - 200, y: third.bottom - 4 };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 20, from.y + 20, { steps: 3 });
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.waitForTimeout(100);
  const drawn = await box(page.locator(".muharrir-rubberband"));
  expect(Math.abs(drawn.left - from.x)).toBeLessThanOrEqual(1.5);
  expect(Math.abs(drawn.right - to.x)).toBeLessThanOrEqual(1.5);
  await page.mouse.up();
});

test("EC-POS-12 a press anywhere in the frame puts the caret on the line it is nearest to", async ({
  page,
}) => {
  await open(page, "lines=6");
  const lines = await Promise.all((await docSurface(page).locator("p").all()).map((p) => box(p)));
  const first = lines[0];
  const last = lines.at(-1);
  if (!first || !last) throw new Error("no lines");
  const wrong: string[] = [];
  for (let row = 0; row < 10; row++)
    for (let col = 0; col < 6; col++) {
      const x = first.left + 1 + ((first.width - 2) * col) / 5;
      const y = first.top + 1 + ((last.bottom - first.top - 2) * row) / 9;
      await page.mouse.click(x, y);
      const far = (l: { top: number; bottom: number }): number =>
        Math.max(l.top - y, y - l.bottom, 0);
      const nearest = Math.min(...lines.map(far));
      // On a line it is that line; in the gap between two, either of them.
      const wanted = lines.filter((l) => far(l) <= (nearest === 0 ? 0 : nearest + 8));
      // The browser reports the new caret a moment after the press.
      const landed = await page
        .waitForFunction(
          (list) => {
            const e = window.__muharrir?.["doc"];
            const top = e?.tiptap.view.coordsAtPos(e.tiptap.state.selection.from).top ?? -1;
            return list.some((l) => top >= l.top - 2 && top <= l.bottom);
          },
          wanted,
          { timeout: 1000 },
        )
        .then(
          () => true,
          () => false,
        );
      if (!landed) wrong.push(`${Math.round(x)},${Math.round(y)}`);
    }
  expect(wrong).toEqual([]);
});

test("EC-POS-13 the caret scrolls its own box and never the page around it, with the box's padding", async ({
  page,
}) => {
  for (const host of ["scroll", "snap"]) {
    await open(page, `host=${host}&lines=40`);
    await page.evaluate(() => {
      document.body.style.minBlockSize = "3000px";
    });
    await select(page, "alpha", 0);
    for (let i = 0; i < 25; i++) await page.keyboard.press("ArrowDown");
    const at = () =>
      page.evaluate(() => {
        const e = window.__muharrir?.["doc"];
        const box = e?.tiptap.view.dom.closest("[data-testid=host]")?.getBoundingClientRect();
        if (!e || !box) throw new Error("no editor");
        const c = e.tiptap.view.coordsAtPos(e.tiptap.state.selection.from);
        return { above: c.top - box.top, below: box.bottom - c.bottom, page: window.scrollY };
      });
    const room = host === "snap" ? 39 : 0;
    await expect
      .poll(async () => (await at()).below, { message: host })
      .toBeGreaterThanOrEqual(room);
    for (let i = 0; i < 20; i++) await page.keyboard.press("ArrowUp");
    await expect
      .poll(async () => (await at()).above, { message: host })
      .toBeGreaterThanOrEqual(room);
    expect((await at()).page).toBe(0);
  }
});

test("EC-POS-16 a found word is marked exactly where it is, scaled, zoomed and right to left", async ({
  page,
}) => {
  for (const query of ["host=scale", "host=zoom", "host=scroll&locale=ar"]) {
    await open(page, query);
    const word = query.endsWith("ar") ? "تكفي" : "gamma";
    await docSurface(page).first().click();
    await page.keyboard.press(`${MOD}+f`);
    await page.locator(".muharrir-find input").first().fill(word);
    const marks = docSurface(page).locator(".muharrir-search-match");
    await expect(marks.first()).toBeVisible();
    const off = await marks.evaluateAll((els) =>
      els.map((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        const a = el.getBoundingClientRect();
        const b = range.getBoundingClientRect();
        return Math.max(Math.abs(a.left - b.left), Math.abs(a.right - b.right));
      }),
    );
    expect(Math.max(...off), query).toBeLessThanOrEqual(0.5);
  }
});

test("EC-POS-17 a button's name is never cut by the edge of the window", async ({ page }) => {
  await open(page, "", { width: 420, height: 500 });
  await select(page, "alpha", 0);
  await expect(bubble(page)).toBeVisible();
  await settled(page);
  for (const button of await bubble(page).getByRole("button").all()) {
    await button.hover();
    const tip = page.getByRole("tooltip");
    if ((await tip.count()) === 0) await page.waitForTimeout(700);
    if ((await tip.count()) === 0) continue;
    await settled(page);
    const t = await box(tip.first());
    expect(t.left).toBeGreaterThanOrEqual(0);
    expect(t.right).toBeLessThanOrEqual(420);
    expect(t.top).toBeGreaterThanOrEqual(0);
    expect(t.bottom).toBeLessThanOrEqual(500);
    await page.mouse.move(2, 498);
    await expect(tip).toHaveCount(0);
  }
});

test("EC-POS-18 in a browser without the top layer the overlays are where they were, above the page", async ({
  page,
}) => {
  await open(page);
  const plain = await gaps(page);
  await page.addInitScript(() => {
    Reflect.deleteProperty(HTMLElement.prototype, "showPopover");
    Reflect.deleteProperty(HTMLElement.prototype, "popover");
  });
  await open(page, "host=header");
  const there = await gaps(page);
  await expect(page.locator("[data-muharrir-top-layer]")).toHaveCount(0);
  expect(Math.abs(there.bubble - plain.bubble)).toBeLessThanOrEqual(1);
  expect(Math.abs(there.menu - plain.menu)).toBeLessThanOrEqual(1);
  await select(page, "beta");
  await bubble(page).getByRole("button", { name: /^Bold/ }).click();
  await expect(docSurface(page).locator("strong")).toHaveText("beta");
});

for (const [host, locale] of [
  ["scale", "en"],
  ["zoom", "en"],
  ["scale", "ar"],
] as const)
  test(`EC-POS-19 a picture's corner stays under the pointer while it is dragged (${host}, ${locale})`, async ({
    page,
  }) => {
    await open(page, `host=${host}&image&locale=${locale}`);
    const figure = docSurface(page).locator("figure.muharrir-image");
    const picture = figure.locator("img");
    await picture.click();
    const handle = page.locator(".muharrir-media-handle");
    await expect(handle).toBeVisible();
    const h = await box(handle);
    const edge = async (): Promise<number> => {
      const b = await box(picture);
      return locale === "ar" ? b.left : b.right;
    };
    const start = await edge();
    const x = (h.left + h.right) / 2;
    const y = (h.top + h.bottom) / 2;
    const by = locale === "ar" ? 60 : -60;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + by, y, { steps: 6 });
    await expect.poll(async () => Math.abs((await edge()) - start - by)).toBeLessThanOrEqual(1.5);
    await page.mouse.up();
    await expect.poll(async () => Math.abs((await edge()) - start - by)).toBeLessThanOrEqual(1.5);
  });

test("EC-POS-20 two editors on one page: only the one in use has a toolbar, and the other's menu closes", async ({
  page,
}) => {
  await open(page, "two");
  await select(page, "beta");
  await expect(bubble(page)).toHaveCount(1);
  await select(page, "gamma", 1, "second");
  await expect(bubble(page)).toHaveCount(1);
  await settled(page);
  const sel = await selection(page);
  expect(Math.abs((await box(bubble(page))).bottom - sel.top)).toBeLessThan(16);
  await bubble(page).getByRole("button", { name: /^Bold/ }).click();
  await expect(page.getByTestId("second").locator("strong")).toHaveText("gamma");
  await expect(page.getByTestId("doc").locator("strong")).toHaveCount(0);
});

test("EC-POS-22 on paper there are no toolbars, handles or menus", async ({ page }) => {
  await open(page);
  await docSurface(page).locator("p").nth(1).hover();
  await select(page, "beta");
  await expect(bubble(page)).toBeVisible();
  await expect(page.locator(".muharrir-handle")).toBeVisible();
  await page.emulateMedia({ media: "print" });
  await expect(bubble(page)).toBeHidden();
  await expect(page.locator(".muharrir-handle")).toBeHidden();
  await expect(docSurface(page).locator("p").first()).toBeVisible();
});

test.describe("EC-POS-23 EC-POS-08", () => {
  // What the browser's own zoom does to a page: the same window holds fewer, larger CSS pixels.
  for (const percent of [25, 67, 125, 150, 300, 500])
    test(`at ${percent} % browser zoom the overlays are exact and inside the window`, async ({
      browser,
      baseURL,
    }) => {
      const zoom = percent / 100;
      const size = { width: Math.round(1600 / zoom), height: Math.round(1200 / zoom) };
      const context = await browser.newContext({
        ...(baseURL ? { baseURL } : {}),
        viewport: size,
        deviceScaleFactor: zoom,
      });
      const page = await context.newPage();
      await open(page, "", size);
      const there = await gaps(page);
      expect(there.bubble).toBeGreaterThanOrEqual(0);
      expect(there.bubble).toBeLessThan(16);
      expect(there.menu).toBeGreaterThanOrEqual(0);
      expect(there.menu).toBeLessThan(16);
      // A one pixel line starts on a whole device pixel.
      const snapped = await page.evaluate(
        () => (window.__position?.snap(10.37) ?? 0) * devicePixelRatio,
      );
      expect(Math.abs(snapped - Math.round(snapped))).toBeLessThan(1e-6);
      await context.close();
    });
});

test("EC-POS-15 another person's caret is drawn where the letters part, on a wrapped line too", async ({
  page,
}) => {
  await page.setViewportSize({ width: 700, height: 900 });
  await page.goto("/collab.html?diagnostics");
  const caret = page.locator('[data-client="bob"] .muharrir-presence-caret[data-user="ada"]');
  await expect(page.locator('[data-client="bob"] .muharrir-prose')).toBeVisible();
  for (const near of ["Two people", "Type in either"]) {
    await page.locator('[data-client="ada"] .muharrir-prose').getByText(near).click();
    await page.keyboard.press("End");
    await expect(caret).toHaveCount(1);
    // Where the same place is in Bob's own copy, by the letters before it.
    await expect
      .poll(async () => {
        const drawn = await box(caret);
        const off = await caret.evaluate((el) => {
          const before = el.previousSibling;
          if (!before) return Number.NaN;
          const range = document.createRange();
          range.selectNodeContents(before);
          const last = [...range.getClientRects()].at(-1);
          return last ? last.right : Number.NaN;
        });
        return Math.abs(drawn.left - off);
      })
      .toBeLessThanOrEqual(1.5);
  }
});
