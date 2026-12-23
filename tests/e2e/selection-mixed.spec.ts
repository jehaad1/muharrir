import { mkdirSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { box, bubble, docSurface, settled } from "./helpers.ts";

/**
 * EC-SEL-17: a selection that crosses text of both directions. The browser owns the geometry, so the rectangles and the
 * Shift+Arrow order are read back from the page and compared with the glyphs themselves, not with a model of them.
 */

test.use({ deviceScaleFactor: 2 });

const dir = ".screenshots/selection-mixed";
mkdirSync(dir, { recursive: true });

const EN = "abc مرحبا بكم def ghi jkl";
const AR = "مرحبا abc def بكم يا أصدقاء";
const doc = (...lines: string[]): unknown => ({
  type: "doc",
  content: lines.map((text) => ({ type: "paragraph", content: [{ type: "text", text }] })),
});

async function open(page: Page, lines: readonly string[]): Promise<void> {
  await page.setViewportSize({ width: 1000, height: 700 });
  await page.goto("/");
  await expect(docSurface(page)).toBeVisible();
  await page.evaluate(
    (json) => window.__muharrir?.["doc"]?.setContent(json as never),
    doc(...lines),
  );
  await page.evaluate(() => document.fonts.ready);
}

/** Select from offset `from` of paragraph `a` to offset `to` of paragraph `b` (text offsets), through the editor. */
async function select(page: Page, a: [number, number], b: [number, number]): Promise<void> {
  await page.evaluate(
    ([from, to]) => {
      const e = window.__muharrir?.["doc"];
      const view = e?.tiptap.view;
      if (!e || !view) throw new Error("no editor");
      const pos = (para: number, off: number): number => {
        let at = 0;
        for (let i = 0; i < para; i++) at += view.state.doc.child(i).nodeSize;
        return at + 1 + off;
      };
      view.focus();
      e.tiptap.commands.setTextSelection({ from: pos(from[0], from[1]), to: pos(to[0], to[1]) });
    },
    [a, b] as const,
  );
}

/** What the browser paints for the live selection: its text and the summed width of its (merged) line rectangles. */
const painted = (page: Page): Promise<{ text: string; width: number }> =>
  page.evaluate(() => {
    const sel = window.getSelection();
    const range = sel?.getRangeAt(0);
    if (!sel || !range) throw new Error("no selection");
    const spans = [...range.getClientRects()]
      .filter((r) => r.width > 0 && r.height > 0 && r.height < 40)
      .map((r) => [r.left, r.right] as const)
      .sort((x, y) => x[0] - y[0]);
    let width = 0;
    let cur: [number, number] | null = null;
    for (const [l, r] of spans) {
      if (cur && l <= cur[1] + 0.5) cur[1] = Math.max(cur[1], r);
      else {
        if (cur) width += cur[1] - cur[0];
        cur = [l, r];
      }
    }
    if (cur) width += cur[1] - cur[0];
    return { text: sel.toString(), width };
  });

/**
 * Shift+Arrow is the browser's: in a block it extends by one character per press in the block's reading direction (the
 * Right key in a left-to-right block, the Left key in a right-to-left one), also across a run of the other script. The
 * selection stays contiguous in the text, and what is painted grows by exactly that glyph each time (no gap, no jump).
 */
for (const [name, line, key] of [
  ["a left-to-right line over an Arabic run", EN, "Shift+ArrowRight"],
  ["a right-to-left line over a Latin run", AR, "Shift+ArrowLeft"],
] as const) {
  test(`EC-SEL-17 Shift+Arrow in ${name} grows the selection one glyph per press, with its rectangles`, async ({
    page,
  }) => {
    await open(page, [line]);
    await select(page, [0, 0], [0, 0]);
    await page.waitForTimeout(250);
    let before = 0;
    for (let i = 1; i < line.length - 1; i++) {
      await page.keyboard.press(key);
      const now = await painted(page);
      expect(now.text, `press ${i}`).toBe(line.slice(0, i));
      // A space has width too; every press adds paint.
      expect(now.width, `press ${i}`).toBeGreaterThan(before);
      before = now.width;
    }
    // The editor's own selection agrees with what is painted.
    await expect
      .poll(() =>
        page.evaluate(() => {
          const s = window.__muharrir?.["doc"]?.tiptap.state.selection;
          return (s?.to ?? 0) - (s?.from ?? 0);
        }),
      )
      .toBe(line.length - 2);
  });
}

test("EC-SEL-17 the rectangles of a selection across a line of both directions cover exactly its glyphs, and stay inside the page", async ({
  page,
}) => {
  await open(page, [EN, AR]);
  // From inside the Arabic run of line 1 to inside the Latin run of line 2: two blocks, two directions, four runs.
  await select(page, [0, 6], [1, 9]);
  await settled(page);
  const result = await page.evaluate(() => {
    const view = window.__muharrir?.["doc"]?.tiptap.view;
    if (!view) throw new Error("no view");
    const sel = window.getSelection();
    const range = sel?.getRangeAt(0);
    if (!sel || !range) throw new Error("no range");
    const host = view.dom.getBoundingClientRect();
    // The glyphs themselves: one rectangle per selected character, from a range of that character alone.
    const chars: DOMRect[] = [];
    const walker = document.createTreeWalker(view.dom, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!range.intersectsNode(n)) continue;
      const text = n.textContent ?? "";
      const start = n === range.startContainer ? range.startOffset : 0;
      const end = n === range.endContainer ? range.endOffset : text.length;
      for (let i = start; i < end; i++) {
        const r = document.createRange();
        r.setStart(n, i);
        r.setEnd(n, i + 1);
        const box = r.getBoundingClientRect();
        if (box.width > 0) chars.push(box);
      }
    }
    const text = sel.toString();
    const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
    // Text rectangles only (a range across blocks also reports the blocks' own boxes).
    const textRects = rects.filter((r) => r.height < 40);
    // Covered x per line: union of intervals, per line (rounded top).
    const cover = (boxes: readonly DOMRect[]): number => {
      const lines = new Map<number, [number, number][]>();
      for (const b of boxes) {
        const key = Math.round(b.top / 4);
        lines.set(key, [...(lines.get(key) ?? []), [b.left, b.right]]);
      }
      let sum = 0;
      for (const spans of lines.values()) {
        spans.sort((x, y) => x[0] - y[0]);
        let [cs, ce] = spans[0] as [number, number];
        for (const [s, e] of spans.slice(1)) {
          if (s <= ce + 0.5) ce = Math.max(ce, e);
          else {
            sum += ce - cs;
            [cs, ce] = [s, e];
          }
        }
        sum += ce - cs;
      }
      return sum;
    };
    return {
      text,
      chars: chars.length,
      glyphs: cover(chars),
      painted: cover(textRects),
      leftmost: Math.min(...textRects.map((r) => r.left)),
      rightmost: Math.max(...textRects.map((r) => r.right)),
      host: { left: host.left, right: host.right },
      lines: new Set(textRects.map((r) => Math.round(r.top / 4))).size,
    };
  });
  expect(result.text.length).toBeGreaterThan(20);
  expect(result.lines).toBe(2);
  // The painted area equals the glyph area (a gap or an overlap in the run order would change the sum).
  expect(Math.abs(result.painted - result.glyphs)).toBeLessThanOrEqual(result.chars * 0.5);
  expect(result.leftmost).toBeGreaterThanOrEqual(result.host.left - 1);
  expect(result.rightmost).toBeLessThanOrEqual(result.host.right + 1);
});

test("EC-SEL-17 the selection toolbar of a mixed-direction selection sits above its first line, in view", async ({
  page,
}) => {
  await open(page, [EN, AR]);
  await select(page, [0, 6], [1, 9]);
  await expect(bubble(page)).toBeVisible();
  await settled(page);
  const first = await page.evaluate(() => {
    const r = window.getSelection()?.getRangeAt(0).getClientRects()[0];
    if (!r) throw new Error("no rectangle");
    return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
  });
  const geometry = {
    bubble: await box(bubble(page)),
    first,
    width: await page.evaluate(() => window.innerWidth),
  };
  expect(geometry.bubble.left).toBeGreaterThanOrEqual(0);
  expect(geometry.bubble.right).toBeLessThanOrEqual(geometry.width);
  // Above the first line (not over the second block's Arabic text), within reach of the first line's own run.
  expect(geometry.bubble.bottom).toBeLessThanOrEqual(geometry.first.top + 1);
  const center = (geometry.bubble.left + geometry.bubble.right) / 2;
  expect(center).toBeGreaterThanOrEqual(
    geometry.first.left - geometry.bubble.right + geometry.bubble.left,
  );
  expect(center).toBeLessThanOrEqual(
    geometry.first.right + (geometry.bubble.right - geometry.bubble.left),
  );
});

for (const theme of ["light", "dark"] as const) {
  for (const lang of ["en", "ar"] as const) {
    test(`EC-SEL-17 screenshot ${theme}/${lang}: a selection across lines of both directions`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1000, height: 560 });
      await page.goto("/");
      await page.getByLabel("Theme").selectOption(theme);
      await page.getByLabel("Language").selectOption(lang);
      await expect(docSurface(page)).toBeVisible();
      await page.evaluate(
        (json) => window.__muharrir?.["doc"]?.setContent(json as never),
        doc(EN, AR, "A plain English line to end the sample."),
      );
      await page.evaluate(() => document.fonts.ready);
      await select(page, [0, 6], [1, 9]);
      await expect(bubble(page)).toBeVisible();
      await settled(page);
      const box = await docSurface(page).locator("p").first().boundingBox();
      if (!box) throw new Error("no box");
      await page.screenshot({
        path: `${dir}/mixed-${theme}-${lang}.png`,
        clip: { x: 0, y: Math.max(0, box.y - 70), width: 1000, height: 230 },
      });
    });
  }
}
