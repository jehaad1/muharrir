import { expect, type Locator, type Page, test } from "@playwright/test";
import { caretAtEnd, docSurface } from "./helpers.ts";

/** Horizontal gaps between a paragraph's content box and its first text line: [start gap, end gap] in px. */
async function gaps(p: Locator): Promise<{ left: number; right: number }> {
  return p.evaluate(async (el) => {
    el.getBoundingClientRect(); // the layout asks for the fonts of the letters just typed
    await document.fonts.ready;
    const box = el.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(el);
    const rects = [...range.getClientRects()];
    const first = rects[0];
    if (!first) throw new Error("no text rect");
    // One line can come in several pieces: Safari gives one per word once the block has a direction.
    const line = rects.filter((r) => r.top < first.bottom && r.bottom > first.top);
    const text = {
      left: Math.min(...line.map((r) => r.left)),
      right: Math.max(...line.map((r) => r.right)),
    };
    const pad = Number.parseFloat(getComputedStyle(el).paddingLeft) || 0;
    return { left: text.left - (box.left + pad), right: box.right - pad - text.right };
  });
}

async function fresh(page: Page): Promise<Locator> {
  const rate = Number(process.env["MUHARRIR_CPU_RATE"] ?? 1);
  if (rate > 1) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate });
  }
  await page.setViewportSize({ width: 1000, height: 800 });
  await page.goto("/");
  const surface = docSurface(page);
  await expect(surface).toBeVisible();
  // Clicking the editor's center can land inside a callout; Ctrl+End is not document-end on macOS.
  // Establish the fixture caret explicitly so this test measures bidi layout, not host shortcuts.
  await caretAtEnd(surface.locator("p").last());
  await page.keyboard.press("Enter");
  await expect(surface.locator("p").last()).toHaveText("");
  return surface;
}

test("EC-BID-01 an Arabic paragraph and an English paragraph each lay out in their own direction", async ({
  page,
}) => {
  const surface = await fresh(page);
  await page.keyboard.type("مرحبا بالعالم");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Hello world");
  const ar = surface.locator("p", { hasText: "مرحبا بالعالم" });
  const en = surface.locator("p", { hasText: "Hello world" }).last();
  const a = await gaps(ar);
  const e = await gaps(en);
  // Arabic hugs the end (right) edge, English the start (left) edge — no user action, no dir attribute set.
  expect(a.right).toBeLessThan(a.left);
  expect(e.left).toBeLessThan(e.right);
  // The editor's DOM says how the line under the caret reads for the browser (EC-BID-04), as `data-auto-dir`, not a
  // `dir` attribute (hosts match `[dir]`); the stored block has no direction of its own.
  await expect(en).toHaveAttribute("data-auto-dir", "ltr");
  expect(await ar.getAttribute("data-auto-dir")).toBeNull();
  await ar.click();
  await expect(ar).toHaveAttribute("data-auto-dir", "rtl"); // the browser reports the new caret a moment later
  expect(await ar.getAttribute("dir")).toBeNull();
  // Marking the block the caret enters moves nothing: the line sits where it sat.
  const after = await gaps(ar);
  expect(Math.abs(after.right - a.right)).toBeLessThan(1);
  expect(Math.abs(after.left - a.left)).toBeLessThan(1);
  const stored = await page.evaluate(() =>
    JSON.stringify(window.__muharrir?.["doc"]?.getJSON() ?? null),
  );
  expect(stored).not.toContain('"dir"');
});

test("EC-BID-02 the first strong character typed into an empty block flips its direction without a jump", async ({
  page,
}) => {
  const surface = await fresh(page);
  const empty = surface.locator("p").last();
  await page.keyboard.type("a");
  await expect(empty).toHaveText("a");
  // Layout settles a frame after typing: poll instead of measuring once (flaked under a loaded runner).
  await expect
    .poll(async () => {
      const g = await gaps(empty);
      return g.left < g.right;
    })
    .toBe(true);
  await page.keyboard.press("Backspace");
  await expect(empty).toHaveText("");
  await page.keyboard.type("ب");
  await expect(empty).toHaveText("ب");
  await expect
    .poll(async () => {
      const g = await gaps(empty);
      return g.right < g.left;
    })
    .toBe(true);
  // The caret stays in the same block while the direction flips.
  await page.keyboard.type("ج");
  await expect(empty).toContainText("بج");
});

test("EC-BID-03 inline code inside Arabic text is isolated from the surrounding run", async ({
  page,
}) => {
  const surface = await fresh(page);
  await page.keyboard.type("استخدم `npm install` الآن ");
  const code = surface.locator("p code").last();
  await expect(code).toHaveText("npm install");
  // Isolated, with its direction taken from its own first letter (plaintext is isolate plus that).
  expect(await code.evaluate((el) => getComputedStyle(el).unicodeBidi)).toBe("plaintext");
});

/** Left edges (px) of each character of an element's only text node, in logical order. */
const charLefts = (code: Locator): Promise<number[]> =>
  code.evaluate((el) => {
    const text = el.firstChild;
    if (!(text instanceof Text)) throw new Error("no text");
    return [...(text.data ?? "")].map((_c, i) => {
      const r = document.createRange();
      r.setStart(text, i);
      r.setEnd(text, i + 1);
      return r.getBoundingClientRect().left;
    });
  });

for (const dir of ["ltr", "rtl"] as const) {
  test(`EC-BID-03 inline code in a ${dir} page keeps the order of its own first letter (punctuation stays put)`, async ({
    page,
  }) => {
    await page.goto("/");
    await expect(docSurface(page)).toBeVisible();
    await page.evaluate((d) => {
      const code = (text: string) => ({ type: "text", text, marks: [{ type: "code" }] });
      window.__muharrir?.["doc"]?.setContent({
        type: "doc",
        attrs: { dir: d },
        content: [
          {
            type: "paragraph",
            content: [
              { type: "text", text: "اكتب " },
              code("x = -1;"),
              { type: "text", text: " هنا" },
            ],
          },
          {
            type: "paragraph",
            content: [
              { type: "text", text: "Write " },
              code("مرحبا!"),
              { type: "text", text: " here" },
            ],
          },
        ],
      });
    }, dir);
    const [latin, arabic] = await page.locator(".pg-doc p code").all();
    if (!latin || !arabic) throw new Error("no code");
    await expect(latin).toHaveText("x = -1;");
    // Left to right inside: the x first, the semicolon last, whatever the page's direction.
    const l = await charLefts(latin);
    expect(l[0]).toBeLessThan(l[l.length - 1] ?? 0);
    // Right to left inside: the Arabic word reads from the right and its "!" ends it on the left.
    const a = await charLefts(arabic);
    expect(a[a.length - 1]).toBeLessThan(a[0] ?? 0);
    expect(await latin.evaluate((el) => getComputedStyle(el).unicodeBidi)).toBe("plaintext");
  });
}

test("EC-LOC-09 Arabic in a code block joins its letters at their own width; Latin code stays monospace", async ({
  page,
}) => {
  await page.goto("/");
  await expect(docSurface(page)).toBeVisible();
  await page.evaluate(() => {
    window.__muharrir?.["doc"]?.setContent({
      type: "doc",
      content: [
        {
          type: "codeBlock",
          content: [{ type: "text", text: "مرحبا\nabcde\niiiii" }],
        },
      ],
    });
  });
  const code = page.locator(".pg-doc pre code").first();
  await expect(code).toContainText("مرحبا");
  await page.evaluate(() => document.fonts.ready);
  const widths = await code.evaluate((el) => {
    const text = el.firstChild;
    if (!(text instanceof Text)) throw new Error("no text");
    const width = (from: number, to: number) => {
      const r = document.createRange();
      r.setStart(text, from);
      r.setEnd(text, to);
      return r.getBoundingClientRect().width;
    };
    return { arabic: width(0, 5), latin: width(6, 11), narrow: width(12, 17) };
  });
  // Monospace Latin: five i's as wide as five letters.
  expect(Math.abs(widths.narrow - widths.latin)).toBeLessThan(1);
  // Arabic drawn on fixed cells is as wide as five Latin cells; joined letters at their own width are narrower.
  expect(widths.arabic).toBeLessThan(widths.latin * 0.9);
  expect(await code.evaluate((el) => getComputedStyle(el).letterSpacing)).toBe("normal");
});
