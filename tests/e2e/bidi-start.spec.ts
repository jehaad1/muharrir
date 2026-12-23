import { expect, type Page, test } from "@playwright/test";
import { docSurface, ink, settled } from "./helpers.ts";

/**
 * EC-BID-12, EC-BID-13: a line with no letter yet sits on the side of the text before it, else the page's, and a list
 * item keeps its marker on the side its own text starts. Measured in the browser: the caret, the text, the hint and
 * the open menu.
 */

type Json = Record<string, unknown>;
type Dir = "ltr" | "rtl";
const p = (text = ""): Json => ({
  type: "paragraph",
  ...(text ? { content: [{ type: "text", text }] } : {}),
});
const item = (text: string): Json => ({ type: "listItem", content: [p(text)] });
const task = (text: string): Json => ({
  type: "taskItem",
  attrs: { checked: false },
  content: [p(text)],
});
const AR = "مرحبا بالعالم";
const EN = "Hello world";
/** The side a line starts on. */
const START = { ltr: "left", rtl: "right" } as const;

async function open(page: Page, dir: Dir, blocks: Json[], locale = "en"): Promise<void> {
  await page.setViewportSize({ width: 1000, height: 800 });
  await page.goto("/");
  if (locale !== "en") await page.getByLabel("Language").selectOption(locale);
  await expect(docSurface(page)).toBeVisible();
  await page.evaluate(
    ([content, d]) => {
      const e = window.__muharrir?.["doc"];
      e?.setContent({ type: "doc", attrs: { dir: d }, content } as never);
      e?.tiptap.view.focus();
      e?.tiptap.commands.setTextSelection((e?.tiptap.state.doc.content.size ?? 2) - 1);
    },
    [blocks, dir] as const,
  );
}

/** Which side of its block the caret is on, once the line has settled there. */
const caretSide = (page: Page): Promise<"left" | "right"> =>
  page.evaluate(() => {
    const view = window.__muharrir?.["doc"]?.tiptap.view;
    if (!view) throw new Error("no editor");
    const head = view.state.selection.$head;
    const block = view.nodeDOM(head.before());
    if (!(block instanceof HTMLElement)) throw new Error("no block");
    const box = block.getBoundingClientRect();
    const x = view.coordsAtPos(head.pos).left;
    return x - box.left < box.right - x ? "left" : "right";
  });

for (const dir of ["rtl", "ltr"] as const)
  for (const [before, way] of [
    [null, dir],
    [AR, "rtl"],
    [EN, "ltr"],
  ] as const)
    test(`EC-BID-12 in a ${dir} page after ${before ? `"${before}"` : "nothing"}, a line with no letter starts on the ${START[way]}; the first letter decides`, async ({
      page,
    }) => {
      await open(page, dir, before ? [p(before), p()] : [p()]);
      await expect.poll(() => caretSide(page), "empty").toBe(START[way]);
      for (const typed of ["/", "@", ":", "-", "(", "#", "12"]) {
        await page.keyboard.type(typed);
        await expect.poll(() => caretSide(page), typed).toBe(START[way]);
        await page.keyboard.press("Escape"); // an open menu
        // The letter that follows decides, whatever came first.
        for (const [letter, side] of [
          ["س", "right"],
          ["b", "left"],
        ] as const) {
          await page.keyboard.type(letter);
          await expect.poll(() => caretSide(page), `${typed}${letter}`).toBe(side);
          await page.keyboard.press("Backspace");
        }
        for (const _ of typed) await page.keyboard.press("Backspace");
        await expect.poll(() => caretSide(page), `${typed} deleted`).toBe(START[way]);
      }
      const stored = await page.evaluate(() =>
        JSON.stringify(window.__muharrir?.["doc"]?.getJSON()?.["content"]),
      );
      expect(stored).not.toContain('"dir"');
    });

test("EC-BID-12 a line of digits stays on its side when the caret leaves it, and Shift+Enter keeps the way", async ({
  page,
}) => {
  await open(page, "ltr", [p(AR), p("0555 123"), p(EN)]);
  const side = (index: number): Promise<string> =>
    page.evaluate((i) => {
      const el = window.__muharrir?.["doc"]?.tiptap.view.dom.children[i];
      if (!el) throw new Error("no block");
      const box = el.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(el);
      const text = [...range.getClientRects()].at(-1);
      if (!text) throw new Error("no text");
      return text.left - box.left < box.right - text.right ? "left" : "right";
    }, index);
  await expect.poll(() => side(1)).toBe("right");
  expect(await side(2)).toBe("left");
  // A new line inside an Arabic block starts on the right before its first letter.
  await page.evaluate((at) => {
    window.__muharrir?.["doc"]?.tiptap.commands.setTextSelection(at);
  }, AR.length + 1);
  await page.keyboard.press("Shift+Enter");
  await expect.poll(() => caretSide(page)).toBe("right");
  await page.keyboard.type("12");
  await expect.poll(() => caretSide(page)).toBe("right");
});

for (const locale of ["ar", "en"] as const)
  test(`EC-BID-12 the ${locale} placeholder and the open slash menu are on the line's side`, async ({
    page,
  }) => {
    const dir: Dir = locale === "ar" ? "rtl" : "ltr";
    await open(page, dir, [p()], locale);
    const hint = docSurface(page).locator(".is-editor-empty");
    await expect(hint).toHaveCount(1);
    // The hint is generated content: read where its ink is.
    await expect
      .poll(async () => {
        const width = await hint.evaluate((el) => el.getBoundingClientRect().width);
        const xs = (await ink(page, hint)).map(([x]) => x);
        return dir === "rtl" ? width - Math.max(...xs) : Math.min(...xs);
      })
      .toBeLessThan(12);
    await page.keyboard.type("/");
    const menu = page.locator(".muharrir-menu").first();
    await expect(menu).toBeVisible();
    await settled(page);
    const block = docSurface(page).locator("p").last();
    const [m, b] = await Promise.all([
      menu.evaluate((el) => el.getBoundingClientRect().toJSON()),
      block.evaluate((el) => el.getBoundingClientRect().toJSON()),
    ]);
    if (dir === "rtl") expect(Math.abs(m.right - b.right)).toBeLessThan(40);
    else expect(Math.abs(m.left - b.left)).toBeLessThan(40);
  });

for (const dir of ["rtl", "ltr"] as const)
  test(`EC-BID-13 in a ${dir} page each list item keeps its marker beside the start of its text`, async ({
    page,
  }) => {
    await open(page, dir, [
      { type: "bulletList", content: [item(AR), item(EN), item("12")] },
      { type: "orderedList", content: [item(EN), item(AR)] },
      { type: "taskList", content: [task(AR), task(EN)] },
    ]);
    const read = () =>
      page.evaluate(() => {
        const dom = window.__muharrir?.["doc"]?.tiptap.view.dom;
        if (!dom) throw new Error("no editor");
        const prose = dom.getBoundingClientRect();
        return [...dom.querySelectorAll("li")].map((li) => {
          const text = li.querySelector("p");
          if (!text) throw new Error("no text");
          const box = text.getBoundingClientRect();
          const input = li.querySelector("input")?.getBoundingClientRect();
          return {
            way: getComputedStyle(li).direction,
            marker: input
              ? input.left < box.left
                ? "ltr"
                : "rtl"
              : getComputedStyle(li).direction,
            // The room for a marker on each side of the text.
            left: box.left - prose.left,
            right: prose.right - box.right,
          };
        });
      });
    await expect
      .poll(async () => (await read()).map((r) => r.way))
      .toEqual(["rtl", "ltr", "ltr", "ltr", "rtl", "rtl", "ltr"]);
    for (const r of await read()) {
      expect(r.marker).toBe(r.way);
      const [start, end] = r.way === "rtl" ? [r.right, r.left] : [r.left, r.right];
      expect(start).toBeGreaterThan(14);
      expect(end).toBeLessThan(2);
    }
  });

test("EC-DAT-03 the Arabic @ menu offers today and tomorrow, as the English one does", async ({
  page,
}) => {
  await open(page, "rtl", [p(AR), p()], "ar");
  await page.keyboard.type("@");
  const menu = page.locator(".muharrir-slash");
  await expect(menu.getByRole("option")).not.toHaveCount(0);
  await expect(menu.locator('[id*="date-"]')).toHaveCount(2);
  await page.keyboard.press("Enter");
  await expect(docSurface(page).locator("time.muharrir-date")).toHaveCount(1);
});
