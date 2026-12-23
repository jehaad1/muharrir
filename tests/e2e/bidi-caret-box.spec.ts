import { expect, type Page, test } from "@playwright/test";
import { docSurface } from "./helpers.ts";

/**
 * EC-POS-03, EC-BID-12: the caret's place where the direction changes. Safari answers a question for an empty range
 * with one box where there are two places, or with none. Here the boxes are withheld from Chromium in the same ways, and
 * the editor must still find what Chromium itself says when it is asked in full. (Safari itself is not run here.)
 */

const LINES = [
  ["12س", "rtl"],
  ["one اثنان three أربعة five", "ltr"],
  ["سَلام (abc) 5٪ لا", "rtl"],
  ["اثنان٥٪ one", "ltr"],
  ["é😀: ٤٥", "rtl"],
  ["-abab12، ", "rtl"],
  ["price 3.5$ ثمن 3-5, end", "ltr"],
  ["plain words", "ltr"],
] as const;

type Withheld = "nothing" | "all" | "all but the first" | "all but the last";
type Places = [before: number, after: number][];

const carets = (page: Page, text: string, dir: string, withheld: Withheld): Promise<Places> =>
  page.evaluate(
    ([text, dir, withheld]) => {
      const e = window.__muharrir?.["doc"];
      if (!e) throw new Error("no editor");
      e.setContent({
        type: "doc",
        content: [{ type: "paragraph", attrs: { dir }, content: [{ type: "text", text }] }],
      });
      const { getClientRects, getBoundingClientRect } = Range.prototype;
      Range.prototype.getClientRects = function () {
        const all = [...getClientRects.call(this)];
        if (!this.collapsed || withheld === "nothing") return all as unknown as DOMRectList;
        const left =
          withheld === "all"
            ? []
            : withheld === "all but the first"
              ? all.slice(0, 1)
              : all.slice(-1);
        return left as unknown as DOMRectList;
      };
      Range.prototype.getBoundingClientRect = function () {
        return this.collapsed && withheld === "all"
          ? new DOMRect()
          : getBoundingClientRect.call(this);
      };
      try {
        const view = e.tiptap.view;
        return Array.from({ length: text.length + 1 }, (_, i): [number, number] => [
          Math.round(view.coordsAtPos(i + 1, -1).left),
          Math.round(view.coordsAtPos(i + 1, 1).left),
        ]);
      } finally {
        Object.assign(Range.prototype, { getClientRects, getBoundingClientRect });
      }
    },
    [text, dir, withheld] as const,
  );

test("EC-POS-03 EC-BID-12 both places of a caret at a change of direction are found when the browser tells one or none", async ({
  page,
}) => {
  await page.goto("/");
  await expect(docSurface(page)).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  // The code arrives in a chunk of its own once the editor is on the page.
  await expect
    .poll(async () => (await carets(page, "12س", "rtl", "all"))[0]?.[0] ?? 0)
    .toBeGreaterThan(0);
  let turns = 0;
  for (const [text, dir] of LINES) {
    const truth = await carets(page, text, dir, "nothing");
    turns += truth.filter(([a, b]) => Math.abs(a - b) > 1).length;
    for (const withheld of ["all", "all but the first", "all but the last"] as const) {
      const found = await carets(page, text, dir, withheld);
      for (const [i, pair] of truth.entries()) {
        // Between the halves of one drawn character there is no place for a caret.
        if (/[\p{M}\u{dc00}-\u{dfff}]/u.test(text[i] ?? "")) continue;
        // Chromium lists the two places in their order on the line, the editor by the character they belong to.
        const want = pair.toSorted((a, b) => a - b);
        const got = (found[i] ?? [0, 0]).toSorted((a, b) => a - b);
        for (const k of [0, 1] as const)
          expect(
            Math.abs((want[k] ?? 0) - (got[k] ?? 0)),
            `"${text}" at ${i}, ${withheld} withheld: ${want} and ${got}`,
          ).toBeLessThanOrEqual(1);
      }
    }
  }
  expect(turns).toBeGreaterThan(12);
});

test("EC-POS-03 between a number and an Arabic letter each side has its own place", async ({
  page,
}) => {
  await page.goto("/");
  await expect(docSurface(page)).toBeVisible();
  for (const withheld of ["all", "all but the first", "all but the last"] as const)
    await expect
      .poll(async () => {
        const [, , turn, end] = await carets(page, "12س", "rtl", withheld);
        if (!turn || !end) throw new Error("no caret");
        // From the right: the end of "12", the start of "س", its end.
        return turn[0] > turn[1] + 5 && turn[1] > end[1] + 5 && end[1] > 0;
      }, withheld)
      .toBe(true);
});
