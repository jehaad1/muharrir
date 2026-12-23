import { expect, type Locator, type Page, test } from "@playwright/test";
import { docSurface } from "./helpers.ts";

/**
 * Block drag and drop edge cases (docs/internals/edge-cases.md EC-DND): the whole subtree moves (02), files are placed by where they drop and
 * ignored outside the editor (07), two editors do not trade blocks (08), a drag survives remote edits (10) and a database
 * card does not start a block drag (12).
 */

const p = (text: string): unknown => ({ type: "paragraph", content: [{ type: "text", text }] });
const item = (text: string, ...more: unknown[]): unknown => ({
  type: "listItem",
  content: [p(text), ...more],
});
const bullets = (...items: unknown[]): unknown => ({ type: "bulletList", content: items });

const DOC = {
  type: "doc",
  content: [
    p("First"),
    bullets(item("parent", bullets(item("child a"), item("child b"))), item("sibling")),
    {
      type: "toggle",
      content: [
        { type: "toggleSummary", content: [{ type: "text", text: "Toggle head" }] },
        { type: "toggleContent", content: [p("toggle body")] },
      ],
    },
    {
      type: "columns",
      content: [
        { type: "column", content: [p("left")] },
        { type: "column", content: [p("right")] },
      ],
    },
    p("Last"),
  ],
};

async function open(page: Page, doc: unknown = DOC): Promise<void> {
  await page.setViewportSize({ width: 1200, height: 1000 });
  await page.goto("/");
  await expect(docSurface(page)).toBeVisible();
  await page.evaluate((json) => window.__muharrir?.["doc"]?.setContent(json as never), doc);
  await page.evaluate(() => document.fonts.ready);
}

/** The document as nested text: `parent > child a, child b` per top-level block. */
const outline = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const out: string[] = [];
    window.__muharrir?.["doc"]?.tiptap.state.doc.forEach((n) => {
      const texts: string[] = [];
      n.descendants((d) => {
        if (d.isText) texts.push(d.text ?? "");
      });
      out.push(texts.join(" | "));
    });
    return out;
  });

const textOf = (page: Page, text: string): Locator =>
  docSurface(page)
    .locator("p, .muharrir-toggle__summary")
    .filter({ hasText: new RegExp(`^${text}$`) })
    .first();

/** Drag the block whose own text is `from` by its handle onto the upper half of the block `to`. */
async function dragOnto(page: Page, from: string, to: string): Promise<void> {
  const src = await textOf(page, from).boundingBox();
  if (!src) throw new Error(`no box for ${from}`);
  await page.mouse.move(2, 2);
  await page.waitForTimeout(250);
  await page.mouse.move(src.x + 20, src.y + src.height / 2);
  await page.mouse.move(src.x + 24, src.y + src.height / 2);
  const grip = page.getByRole("button", { name: /Drag to move/ });
  await expect(grip).toBeVisible();
  await page.waitForTimeout(200);
  const g = await grip.boundingBox();
  const dst = await textOf(page, to).boundingBox();
  if (!g || !dst) throw new Error("no grip or target");
  await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
  await page.mouse.down();
  await page.mouse.move(g.x + 10, g.y + 10, { steps: 3 });
  await page.mouse.move(dst.x + 60, dst.y + 2, { steps: 14 });
  await expect(page.locator(".muharrir-drop-indicator")).toBeVisible();
  await page.mouse.up();
}

/** Hover at (x, y) and drag the handle that appears onto the upper half of the block `to`. */
async function dragFrom(page: Page, at: { x: number; y: number }, to: string): Promise<void> {
  await page.mouse.move(2, 2);
  await page.waitForTimeout(250);
  await page.mouse.move(at.x, at.y);
  await page.mouse.move(at.x + 3, at.y);
  const grip = page.getByRole("button", { name: /Drag to move/ });
  await expect(grip).toBeVisible();
  await page.waitForTimeout(200);
  const g = await grip.boundingBox();
  const dst = await textOf(page, to).boundingBox();
  if (!g || !dst) throw new Error("no grip or target");
  await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
  await page.mouse.down();
  await page.mouse.move(g.x + 10, g.y + 10, { steps: 3 });
  await page.mouse.move(dst.x + 60, dst.y + 2, { steps: 14 });
  await expect(page.locator(".muharrir-drop-indicator")).toBeVisible();
  await page.mouse.up();
}

test("EC-DND-02 a list item takes its sub-items along, a toggle its body, a column its blocks", async ({
  page,
}) => {
  await open(page);
  expect((await outline(page))[1]).toBe("parent | child a | child b | sibling");
  await dragOnto(page, "parent", "First");
  expect(await outline(page)).toEqual([
    "parent | child a | child b",
    "First",
    "sibling",
    "Toggle head | toggle body",
    "left | right",
    "Last",
  ]);
  await dragOnto(page, "Toggle head", "First");
  expect((await outline(page)).slice(0, 3)).toEqual([
    "parent | child a | child b",
    "Toggle head | toggle body",
    "First",
  ]);
  // The columns block itself, held by the gap between its two columns.
  const left = await textOf(page, "left").boundingBox();
  const right = await textOf(page, "right").boundingBox();
  if (!left || !right) throw new Error("no columns");
  await dragFrom(page, { x: (left.x + left.width + right.x) / 2, y: left.y + 4 }, "First");
  expect((await outline(page)).slice(0, 4)).toEqual([
    "parent | child a | child b",
    "Toggle head | toggle body",
    "left | right",
    "First",
  ]);
});

/** A real PNG as bytes (so the content sniffer sees genuine magic numbers). */
async function png(page: Page): Promise<number[]> {
  return page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 60;
    canvas.height = 40;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no canvas");
    ctx.fillStyle = "#3b82f6";
    ctx.fillRect(0, 0, 60, 40);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/png"));
    return Array.from(new Uint8Array((await blob?.arrayBuffer()) ?? new ArrayBuffer(0)));
  });
}

/** Drop a file at a point of the page; returns whether the page's default (navigating to the file) was prevented. */
async function dropAt(
  page: Page,
  bytes: number[],
  at: { x: number; y: number },
): Promise<{ prevented: boolean }> {
  return page.evaluate(
    ([data, x, y]) => {
      const target = document.elementFromPoint(x as number, y as number) ?? document.body;
      const dt = new DataTransfer();
      dt.items.add(
        new File([new Uint8Array(data as number[])], "dropped.png", { type: "image/png" }),
      );
      const over = new DragEvent("dragover", {
        bubbles: true,
        cancelable: true,
        dataTransfer: dt,
        clientX: x as number,
        clientY: y as number,
      });
      target.dispatchEvent(over);
      const drop = new DragEvent("drop", {
        bubbles: true,
        cancelable: true,
        dataTransfer: dt,
        clientX: x as number,
        clientY: y as number,
      });
      target.dispatchEvent(drop);
      return { prevented: drop.defaultPrevented };
    },
    [bytes, at.x, at.y] as const,
  );
}

const kinds = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const out: string[] = [];
    window.__muharrir?.["doc"]?.tiptap.state.doc.forEach((n) => {
      out.push(n.type.name === "paragraph" ? n.textContent : n.type.name);
    });
    return out;
  });

/** Hold the block `from` by its handle and hover the upper half of `over`; the caller edits the document, then releases. */
async function hold(page: Page, from: string, over: string): Promise<{ x: number; y: number }> {
  const src = await textOf(page, from).boundingBox();
  const dst = await textOf(page, over).boundingBox();
  if (!src || !dst) throw new Error("no box");
  await page.mouse.move(2, 2);
  await page.mouse.move(src.x + 20, src.y + 8);
  await page.mouse.move(src.x + 24, src.y + 8);
  const g = await page.getByRole("button", { name: /Drag to move/ }).boundingBox();
  if (!g) throw new Error("no grip");
  await page.mouse.move(g.x + 16, g.y + 16);
  await page.mouse.down();
  await page.mouse.move(g.x + 26, g.y + 6, { steps: 3 });
  await page.mouse.move(dst.x + 60, dst.y + 2, { steps: 10 });
  await expect(page.locator(".muharrir-drop-indicator")).toBeVisible();
  return { x: dst.x + 62, y: dst.y + 3 };
}

const plain = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const out: string[] = [];
    window.__muharrir?.["doc"]?.tiptap.state.doc.forEach((n) => void out.push(n.textContent));
    return out;
  });

const four = { type: "doc", content: [p("one"), p("two"), p("three"), p("four")] };

test("EC-DND-10 a block held over a target stays aimed at it while others insert text above", async ({
  page,
}) => {
  await open(page, four);
  const at = await hold(page, "four", "two");
  await page.evaluate(() =>
    window.__muharrir?.["doc"]?.tiptap.commands.insertContentAt(0, [
      { type: "paragraph", content: [{ type: "text", text: "remote 1" }] },
      { type: "paragraph", content: [{ type: "text", text: "remote 2" }] },
    ]),
  );
  await page.mouse.move(at.x, at.y, { steps: 2 });
  await page.mouse.up();
  await expect
    .poll(() => plain(page))
    .toEqual(["remote 1", "remote 2", "one", "four", "two", "three"]);
});

test("EC-DND-10 when the target block is deleted mid-drag the move is canceled and says so", async ({
  page,
}) => {
  await open(page, four);
  const at = await hold(page, "four", "two");
  await page.evaluate(() => {
    const v = window.__muharrir?.["doc"]?.tiptap.view;
    if (!v) throw new Error("no view");
    let pos = 0;
    v.state.doc.forEach((n, off) => {
      if (n.textContent === "two") pos = off;
    });
    const node = v.state.doc.nodeAt(pos);
    if (node) v.dispatch(v.state.tr.delete(pos, pos + node.nodeSize));
  });
  await page.mouse.move(at.x, at.y, { steps: 2 });
  await page.mouse.up();
  await expect(page.getByRole("status").filter({ hasText: /Move canceled/ })).toHaveCount(1);
  expect(await plain(page)).toEqual(["one", "three", "four"]);
  await expect(page.locator(".muharrir-drop-indicator")).toHaveCount(0);
});

const table = {
  type: "table",
  content: [
    {
      type: "tableRow",
      content: [
        { type: "tableCell", content: [p("c1")] },
        { type: "tableCell", content: [p("c2")] },
      ],
    },
  ],
};

test("EC-SRT-12 blocks in a column are reordered in it by keyboard and by drag, and an embedded editor moves as one piece", async ({
  page,
}) => {
  const inner = { type: "doc", content: [p("inner one"), p("inner two")] };
  await open(page, {
    type: "doc",
    content: [
      p("Top"),
      {
        type: "columns",
        content: [
          { type: "column", content: [p("l1"), p("l2"), p("l3")] },
          { type: "column", content: [p("r1")] },
        ],
      },
      { type: "island", attrs: { doc: inner } },
      p("Last"),
    ],
  });
  /** `Top | [l1 l2 l3 / r1] | <inner one inner two> | Last` */
  const shape = (): Promise<string> =>
    page.evaluate(() => {
      const out: string[] = [];
      const texts = (json: unknown): string =>
        [...JSON.stringify(json).matchAll(/"text":"([^"]*)"/g)].map((m) => m[1]).join(" ");
      window.__muharrir?.["doc"]?.tiptap.state.doc.forEach((n) => {
        if (n.type.name === "columns")
          out.push(`[${n.content.content.map((c) => texts(c.toJSON())).join(" / ")}]`);
        else out.push(n.type.name === "island" ? `<${texts(n.attrs["doc"])}>` : n.textContent);
      });
      return out.join(" | ");
    });
  await expect.poll(shape).toBe("Top | [l1 l2 l3 / r1] | <inner one inner two> | Last");

  // Keyboard: up to the top of its column and no further.
  await textOf(page, "l3").click();
  for (let i = 0; i < 4; i++) await page.keyboard.press("ControlOrMeta+Shift+ArrowUp");
  await expect.poll(shape).toBe("Top | [l3 l1 l2 / r1] | <inner one inner two> | Last");

  // Drag: within the column.
  await dragOnto(page, "l2", "l1");
  await expect.poll(shape).toBe("Top | [l3 l2 l1 / r1] | <inner one inner two> | Last");

  // The embedded editor goes with all it holds, in one undo step.
  const frame = docSurface(page).locator("[data-type=island], .muharrir-island").first();
  const box = await frame.boundingBox();
  if (!box) throw new Error("no embedded editor");
  await dragFrom(page, { x: box.x + 6, y: box.y + 6 }, "Top");
  await expect.poll(shape).toBe("<inner one inner two> | Top | [l3 l2 l1 / r1] | Last");
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(shape).toBe("Top | [l3 l2 l1 / r1] | <inner one inner two> | Last");
});

test("EC-DND-07 a dropped file lands by its coordinates: after the block, inside a table cell, nowhere when outside the editor", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1200, height: 1000 });
  await page.goto("/?media");
  await expect(docSurface(page)).toBeVisible();
  const fresh = (): Promise<void> =>
    page.evaluate((json) => window.__muharrir?.["doc"]?.setContent(json as never), {
      type: "doc",
      content: [p("one"), p("two"), table, p("three")],
    });
  const bytes = await png(page);
  const at = async (find: string, dy: number): Promise<{ x: number; y: number }> => {
    const b = await textOf(page, find).boundingBox();
    if (!b) throw new Error(`no box for ${find}`);
    return { x: b.x + 10, y: dy > 0 ? b.y + dy : b.y + b.height + dy };
  };

  await fresh();
  await dropAt(page, bytes, await at("two", -3));
  await expect.poll(() => kinds(page)).toEqual(["one", "two", "image", "table", "three"]);

  await fresh();
  await dropAt(page, bytes, await at("c2", -5));
  await expect
    .poll(() =>
      page.evaluate(() => {
        const cells: string[] = [];
        window.__muharrir?.["doc"]?.tiptap.state.doc.descendants((n) => {
          if (n.type.name === "tableCell")
            cells.push(n.content.content.map((c) => c.type.name).join("+"));
        });
        return cells;
      }),
    )
    .toEqual(["paragraph", "paragraph+image"]);

  // Outside the editor (the page margin): the document is untouched.
  await fresh();
  await dropAt(page, bytes, { x: 4, y: 4 });
  await page.waitForTimeout(300);
  expect(await kinds(page)).toEqual(["one", "two", "table", "three"]);
});

test("EC-DND-07 a file dropped on the upper half of a block lands before it, where a block may stand there", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1200, height: 1000 });
  await page.goto("/?media");
  await expect(docSurface(page)).toBeVisible();
  const list = {
    type: "bulletList",
    content: [
      { type: "listItem", content: [p("i1")] },
      { type: "listItem", content: [p("i2")] },
    ],
  };
  const fresh = (): Promise<void> =>
    page.evaluate((json) => window.__muharrir?.["doc"]?.setContent(json as never), {
      type: "doc",
      content: [p("one"), p("two"), { type: "divider" }, table, list, p("three")],
    });
  const bytes = await png(page);
  const surface = docSurface(page);
  const drop = async (target: Locator, half: "upper" | "lower"): Promise<void> => {
    const b = await target.boundingBox();
    if (!b) throw new Error("no box");
    await dropAt(page, bytes, { x: b.x + 10, y: half === "upper" ? b.y + 2 : b.y + b.height - 2 });
  };
  const cells = (): Promise<string[]> =>
    page.evaluate(() => {
      const out: string[] = [];
      window.__muharrir?.["doc"]?.tiptap.state.doc.descendants((n) => {
        if (n.type.name === "tableCell")
          out.push(n.content.content.map((c) => c.type.name).join("+"));
      });
      return out;
    });

  await fresh();
  await drop(textOf(page, "one"), "upper");
  await expect
    .poll(() => kinds(page))
    .toEqual(["image", "one", "two", "divider", "table", "bulletList", "three"]);
  await page.keyboard.press("ControlOrMeta+z");
  await expect
    .poll(() => kinds(page))
    .toEqual(["one", "two", "divider", "table", "bulletList", "three"]);

  await fresh();
  await drop(textOf(page, "two"), "upper");
  await expect
    .poll(() => kinds(page))
    .toEqual(["one", "image", "two", "divider", "table", "bulletList", "three"]);

  // A block without text: both halves.
  for (const [half, order] of [
    ["upper", ["one", "two", "image", "divider", "table", "bulletList", "three"]],
    ["lower", ["one", "two", "divider", "image", "table", "bulletList", "three"]],
  ] as const) {
    await fresh();
    const line = await surface.locator("hr").boundingBox();
    if (!line) throw new Error("no divider");
    await dropAt(page, bytes, { x: line.x + 10, y: line.y + (half === "upper" ? -2 : 3) });
    await expect.poll(() => kinds(page)).toEqual(order);
  }

  await fresh();
  await drop(textOf(page, "c2"), "upper");
  await expect.poll(() => cells()).toEqual(["paragraph", "image+paragraph"]);

  // A list holds items only: from its first item the file goes in front of the list, from a later one after it.
  await fresh();
  await drop(textOf(page, "i1"), "upper");
  await expect
    .poll(() => kinds(page))
    .toEqual(["one", "two", "divider", "table", "image", "bulletList", "three"]);
  await fresh();
  await drop(textOf(page, "i2"), "upper");
  await expect
    .poll(() => kinds(page))
    .toEqual(["one", "two", "divider", "table", "bulletList", "image", "three"]);
});

test("EC-DND-08 a block handle never moves a block into the other editor on the page", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await page.goto("/collab.html?diagnostics");
  const editors = page.locator(".muharrir-prose[contenteditable=true]");
  await expect(editors).toHaveCount(2);
  const snapshot = (): Promise<string[][]> =>
    page.evaluate(() =>
      Object.values(window.__muharrir ?? {}).map((e) => {
        const out: string[] = [];
        e.tiptap.state.doc.forEach((n) => void out.push(n.textContent));
        return out;
      }),
    );
  const before = await snapshot();
  const from = await editors.nth(0).locator("p").first().boundingBox();
  const to = await editors.nth(1).locator("p").first().boundingBox();
  if (!from || !to) throw new Error("no boxes");
  await page.mouse.move(2, 2);
  await page.mouse.move(from.x + 20, from.y + 8);
  await page.mouse.move(from.x + 24, from.y + 8);
  const grip = page.getByRole("button", { name: /Drag to move/ });
  await expect(grip).toBeVisible();
  const g = await grip.boundingBox();
  if (!g) throw new Error("no grip");
  await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
  await page.mouse.down();
  await page.mouse.move(g.x + 10, g.y + 10, { steps: 3 });
  await page.mouse.move(to.x + 60, to.y + 2, { steps: 14 });
  // Over the other editor there is no drop position at all.
  await expect(page.locator(".muharrir-drop-indicator")).toBeHidden();
  await page.mouse.up();
  await page.waitForTimeout(300);
  expect(await snapshot()).toEqual(before);
});

test("EC-DND-12 dragging a database card or row out of its block never starts a block drag", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1200, height: 1000 });
  for (const view of ["gallery", "list"]) {
    await page.goto(`/database.html?view=${view}&diagnostics`);
    const items = page.locator(view === "gallery" ? ".muharrir-db-card" : ".muharrir-db-list__row");
    await expect(items.first()).toBeVisible();
    const blocks = (): Promise<string[]> =>
      page.evaluate(() => {
        const out: string[] = [];
        window.__muharrir?.["db"]?.tiptap.state.doc.forEach((n) => void out.push(n.type.name));
        return out;
      });
    const before = await blocks();
    expect(before.slice(-3)).toEqual(["paragraph", "database", "paragraph"]);
    const a = await items.nth(0).boundingBox();
    const after = await page.getByText("A paragraph after the database.").boundingBox();
    if (!a || !after) throw new Error("no boxes");
    await page.mouse.move(a.x + 20, a.y + 20);
    await page.mouse.down();
    await page.mouse.move(a.x + 40, a.y + 60, { steps: 4 });
    // Dragged all the way out to the paragraph below the database.
    await page.mouse.move(after.x + 60, after.y + 2, { steps: 12 });
    await expect(page.locator(".muharrir-drop-indicator")).toHaveCount(0);
    await expect(page.getByRole("status").filter({ hasText: /Moved/ })).toHaveCount(0);
    await page.mouse.up();
    expect(await blocks()).toEqual(before);
  }
});
