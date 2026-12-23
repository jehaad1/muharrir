import { mkdirSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { docSurface } from "./helpers.ts";

/**
 * EC-LST-09: completed-task styling in right-to-left and dark. Decision (docs/internals/design-system.md §3.3): completed text is dimmed to the
 * `fg-subtle` token and struck through, and it still meets the 4.5:1 text contrast, so there is no exemption to record;
 * the strike line is decoration and keeps 3:1 against the page.
 */

test.use({ deviceScaleFactor: 2 });
const dir = ".screenshots/task-list";
mkdirSync(dir, { recursive: true });

const item = (text: string, checked: boolean): unknown => ({
  type: "taskItem",
  attrs: { checked },
  content: [{ type: "paragraph", content: [{ type: "text", text }] }],
});
const LISTS = {
  en: {
    type: "taskList",
    content: [
      item("Send the invoice", true),
      item("Book the venue for Friday", false),
      item("Reply to Layla", true),
      item("Print the agenda", false),
    ],
  },
  ar: {
    type: "taskList",
    content: [
      item("إرسال الفاتورة", true),
      item("حجز القاعة ليوم الجمعة", false),
      item("الرد على ليلى", true),
      item("طباعة جدول الأعمال", false),
    ],
  },
};

async function open(page: Page, theme: "light" | "dark", lang: "en" | "ar"): Promise<void> {
  await page.setViewportSize({ width: 900, height: 560 });
  await page.goto("/");
  await page.getByLabel("Theme").selectOption(theme);
  await page.getByLabel("Language").selectOption(lang);
  await expect(docSurface(page)).toBeVisible();
  // A list reads in the page's direction, so each language shows the list written in it (a list of the other script
  // in a page of this direction keeps this page's side for its box).
  const doc = { type: "doc", content: [LISTS[lang]] };
  await page.evaluate((json) => window.__muharrir?.["doc"]?.setContent(json as never), doc);
  await page.evaluate(() => document.fonts.ready);
  // Blur the editor so no caret or focus ring is in the way of the picture.
  await page.mouse.click(5, 5);
}

interface Measured {
  readonly direction: string;
  readonly checked: boolean;
  readonly box: { left: number; right: number };
  readonly text: { left: number; right: number; color: string; line: string; lineColor: string };
  readonly boxColors: { background: string; border: string };
  readonly page: string;
}

const measure = (page: Page): Promise<Measured[]> =>
  docSurface(page)
    .locator("li[data-checked]")
    .evaluateAll((items) =>
      items.map((li) => {
        const label = li.querySelector("label > input");
        const body = li.querySelector(":scope > div");
        if (!(label instanceof HTMLElement) || !(body instanceof HTMLElement))
          throw new Error("task item without a box and text");
        const p = body.querySelector("p") ?? body;
        const lr = label.getBoundingClientRect();
        const pr = p.getBoundingClientRect();
        const cs = getComputedStyle(p);
        const root = li.closest(".muharrir-root");
        const ls = getComputedStyle(label);
        return {
          direction: getComputedStyle(li).direction,
          checked: li.getAttribute("data-checked") === "true",
          box: { left: lr.left, right: lr.right },
          text: {
            left: pr.left,
            right: pr.right,
            color: cs.color,
            line: cs.textDecorationLine,
            lineColor: cs.textDecorationColor,
          },
          boxColors: { background: ls.backgroundColor, border: ls.borderTopColor },
          page: root ? getComputedStyle(root).backgroundColor : "",
        };
      }),
    );

const rgb = (css: string): [number, number, number] => {
  const m = /rgba?\((\d+)[ ,]+(\d+)[ ,]+(\d+)/.exec(css);
  if (!m) throw new Error(`not a color: ${css}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
};
const lum = ([r, g, b]: [number, number, number]): number => {
  const c = (v: number): number => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b);
};
const contrast = (a: string, b: string): number => {
  const [x, y] = [lum(rgb(a)), lum(rgb(b))].sort((p, q) => q - p) as [number, number];
  return (x + 0.05) / (y + 0.05);
};

for (const theme of ["light", "dark"] as const) {
  for (const lang of ["en", "ar"] as const) {
    test(`EC-LST-09 completed tasks ${theme}/${lang}: struck and dimmed, still readable, the box at the inline start`, async ({
      page,
    }) => {
      await open(page, theme, lang);
      const items = await measure(page);
      expect(items).toHaveLength(4);
      const bg = items[0]?.page ?? "";
      for (const it of items) {
        // The box leads the text in the line's own direction.
        if (it.direction === "rtl") expect(it.box.left).toBeGreaterThanOrEqual(it.text.right - 1);
        else expect(it.box.right).toBeLessThanOrEqual(it.text.left + 1);
        if (it.checked) {
          expect(it.text.line).toContain("line-through");
          // Completed text is dimmed, never washed out: the text contrast of the page holds.
          expect(contrast(it.text.color, bg)).toBeGreaterThanOrEqual(4.5);
          // The strike line is a decoration that still reads against the page.
          expect(contrast(it.text.lineColor, bg)).toBeGreaterThanOrEqual(3);
          // The ticked box is the accent, so a done task is found without reading it.
          expect(it.boxColors.background).toBe(it.boxColors.border);
        } else {
          expect(it.text.line).not.toContain("line-through");
          expect(contrast(it.text.color, bg)).toBeGreaterThanOrEqual(7);
          expect(it.boxColors.background).not.toBe(it.boxColors.border);
        }
      }
      // Done text is visibly dimmer than open text, in both lists.
      const done = items.filter((i) => i.checked);
      const undone = items.filter((i) => !i.checked);
      expect(done.every((d) => d.text.color !== undone[0]?.text.color)).toBe(true);
      expect(items.every((i) => i.direction === (lang === "ar" ? "rtl" : "ltr"))).toBe(true);
      await docSurface(page).screenshot({ path: `${dir}/tasks-${theme}-${lang}.png` });
    });
  }
}

test("EC-LST-09 a done task does not strike its open sub-task, and the box is a real checkbox that toggles", async ({
  page,
}) => {
  await open(page, "light", "en");
  const nested = {
    type: "doc",
    content: [
      {
        type: "taskList",
        content: [
          {
            type: "taskItem",
            attrs: { checked: true },
            content: [
              { type: "paragraph", content: [{ type: "text", text: "Plan the trip" }] },
              { type: "taskList", content: [item("Book the flights", false)] },
            ],
          },
        ],
      },
    ],
  };
  await page.evaluate((json) => window.__muharrir?.["doc"]?.setContent(json as never), nested);
  const lines = await docSurface(page)
    .locator("li[data-checked] p")
    .evaluateAll((ps) => ps.map((p) => getComputedStyle(p).textDecorationLine));
  expect(lines[0]).toContain("line-through");
  expect(lines[1]).not.toContain("line-through");
  // Clicking the child's box ticks it, struck at once.
  await docSurface(page).locator("li[data-checked] li input").click();
  await expect(docSurface(page).locator("li[data-checked] li")).toHaveAttribute(
    "data-checked",
    "true",
  );
  const after = await docSurface(page)
    .locator("li[data-checked] li p")
    .evaluate((p) => getComputedStyle(p).textDecorationLine);
  expect(after).toContain("line-through");
});
