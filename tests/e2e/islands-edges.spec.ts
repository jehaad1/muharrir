import { expect, type Page, test } from "@playwright/test";
import { box, bubble, caretAtStart, docSurface, settled } from "./helpers.ts";

/**
 * The edges of a nested editor (docs/internals/nested-editors.md), on `/geometry.html?islands`: lines around one card with words and one that is
 * empty. Entering and leaving with the arrows, deleting, moving, and what each editor's overlays do.
 */

const card = (page: Page, n = 0) => docSurface(page).locator(".muharrir-island").nth(n);
const inner = (page: Page, n = 0) => card(page, n).locator("[contenteditable=true]");
const line = (page: Page, text: string) =>
  docSurface(page)
    .locator(":scope > p")
    .filter({ hasText: new RegExp(`^${text}$`) });

async function open(page: Page, query = ""): Promise<void> {
  await page.setViewportSize({ width: 900, height: 900 });
  await page.goto(`/geometry.html?islands&${query}`);
  await expect(inner(page, 0)).toBeVisible();
  await expect(inner(page, 1)).toBeVisible();
  await settled(page);
}

/** Put the caret in the parent at the start or the end of the line `text`. */
async function caret(page: Page, text: string, end = true): Promise<void> {
  await page.evaluate(
    ([needle, atEnd]) => {
      const e = window.__muharrir?.["doc"];
      let at = -1;
      e?.tiptap.state.doc.forEach((node, offset) => {
        if (node.textContent === needle && node.isTextblock)
          at = offset + 1 + (atEnd ? node.content.size : 0);
      });
      if (!e || at < 0) throw new Error(`no ${needle}`);
      e.tiptap.view.focus();
      e.tiptap.commands.setTextSelection(at);
    },
    [text, end] as const,
  );
}

const types = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const out: string[] = [];
    window.__muharrir?.["doc"]?.tiptap.state.doc.forEach((n) => {
      out.push(n.type.name === "island" ? "island" : n.textContent);
    });
    return out;
  });

const problems = (page: Page): string[] => {
  const out: string[] = [];
  page.on("pageerror", (e) => out.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") out.push(m.text());
  });
  return out;
};

test("EC-NST-02 a press on the card's edge selects the card, a press inside puts the caret there", async ({
  page,
}) => {
  await open(page);
  const b = await box(card(page));
  await page.mouse.click(b.left + 3, (b.top + b.bottom) / 2);
  await expect(card(page)).toHaveAttribute("data-selected", "");
  await expect(docSurface(page)).toBeFocused();
  await line(page, "after").click();
  await expect(card(page)).not.toHaveAttribute("data-selected", "");
  await inner(page).getByText("inside words").click();
  await expect(inner(page)).toBeFocused();
  await expect(card(page)).not.toHaveAttribute("data-selected", "");
});

test("EC-NST-04 the arrows go from the lines around into the card, at the near edge, and typing lands there", async ({
  page,
}) => {
  await open(page);
  await caret(page, "before");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.type("A");
  await expect(inner(page)).toHaveText(/A/);
  await expect(line(page, "before")).toHaveCount(1);

  await caret(page, "between", false);
  await page.keyboard.press("ArrowUp");
  await page.keyboard.type("B");
  await expect(inner(page)).toHaveText(/B/);

  // Sideways too: right from the end of the line above starts at the card's first letter, left from below at its last.
  await caret(page, "before");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.type("1");
  await expect(inner(page)).toHaveText(/^1/);
  await caret(page, "between", false);
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.type("2");
  await expect(inner(page)).toHaveText(/2$/);
  expect(await types(page)).toEqual(["before", "island", "between", "island", "after"]);
});

test("EC-NST-06 Backspace at the start of a card stays in it; in an empty card it selects the card, then deletes it", async ({
  page,
}) => {
  await open(page);
  await caretAtStart(inner(page).locator("p").first()); // Home scrolls on macOS, it does not move the caret
  await page.keyboard.press("Backspace");
  await expect(inner(page)).toHaveText("inside words");
  expect(await types(page)).toEqual(["before", "island", "between", "island", "after"]);

  await inner(page, 1).click();
  await page.keyboard.press("Backspace");
  await expect(card(page, 1)).toHaveAttribute("data-selected", "");
  expect(await types(page)).toEqual(["before", "island", "between", "island", "after"]);
  await page.keyboard.press("Backspace");
  await expect.poll(() => types(page)).toEqual(["before", "island", "between", "after"]);
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => types(page)).toEqual(["before", "island", "between", "island", "after"]);
});

test("EC-NST-09 a card moved or deleted by the page while its text is being written: the text goes with it, nothing breaks", async ({
  page,
}) => {
  const errors = problems(page);
  await open(page);
  await inner(page).click();
  await page.keyboard.press("End");
  await page.keyboard.type(" kept");
  await page.evaluate(() => {
    const e = window.__muharrir?.["doc"];
    const list = e?.blocks.list() ?? [];
    const first = list.find((b) => b.type === "island");
    const last = list.at(-1);
    if (!e || !first || !last) throw new Error("no blocks");
    e.blocks.move([first.id], { after: last.id });
  });
  await expect.poll(() => types(page)).toEqual(["before", "between", "island", "after", "island"]);
  await expect
    .poll(() =>
      page.evaluate(() => {
        const doc = window.__muharrir?.["doc"]?.tiptap.state.doc;
        return JSON.stringify(doc?.lastChild?.attrs["doc"]);
      }),
    )
    .toContain("inside words kept");
  await inner(page, 1).click();
  await page.keyboard.press("End");
  await page.keyboard.type(" lost");
  await page.evaluate(() => {
    const e = window.__muharrir?.["doc"];
    const last = e?.blocks.list().at(-1);
    if (e && last) e.blocks.remove([last.id]);
  });
  await expect.poll(() => types(page)).toEqual(["before", "between", "island", "after"]);
  await page.waitForTimeout(500); // longer than any delayed write
  expect(await types(page)).toEqual(["before", "between", "island", "after"]);
  expect(errors).toEqual([]);
});

test("EC-NST-20 a card's toolbar and menu sit at its own words, and the page's go away while it is in use", async ({
  page,
}) => {
  await open(page);
  await line(page, "before").dblclick({ position: { x: 12, y: 10 } });
  await expect(bubble(page)).toHaveCount(1);
  await inner(page)
    .locator("p")
    .dblclick({ position: { x: 12, y: 10 } });
  await expect(bubble(page)).toHaveCount(1);
  await settled(page);
  const words = await page.evaluate(() => {
    const r = window.getSelection()?.getRangeAt(0).getClientRects()[0];
    return { top: r?.top ?? 0, bottom: r?.bottom ?? 0 };
  });
  const bar = await box(bubble(page));
  const gap = bar.top < words.top ? words.top - bar.bottom : bar.top - words.bottom;
  expect(gap).toBeGreaterThanOrEqual(0);
  expect(gap).toBeLessThan(16);
  // The toolbar acts on the card's words, not on the page's.
  await bubble(page).getByRole("button", { name: /^Bold/ }).click();
  await expect(inner(page).locator("strong")).toHaveCount(1);
  await expect(line(page, "before").locator("strong")).toHaveCount(0);
});

test("EC-NST-27 a card is moved by its handle like any block, with its text", async ({ page }) => {
  await open(page);
  const b = await box(card(page));
  await page.mouse.move(b.left + 3, (b.top + b.bottom) / 2);
  const grip = page.getByRole("button", { name: /Drag to move/ });
  await expect(grip).toBeVisible();
  await page.waitForTimeout(250);
  const g = await box(grip);
  await page.mouse.move((g.left + g.right) / 2, (g.top + g.bottom) / 2);
  await page.mouse.down();
  const end = await box(line(page, "after"));
  await page.mouse.move(end.left + 60, end.top, { steps: 6 });
  await page.mouse.move(end.left + 60, end.bottom - 2, { steps: 6 });
  await expect(page.locator(".muharrir-drop-indicator")).toBeVisible();
  await page.mouse.up();
  await expect.poll(() => types(page)).toEqual(["before", "between", "island", "after", "island"]);
  await expect(inner(page, 1)).toHaveText("inside words");
});

test("EC-NST-29 in a shadow tree the keys of a card stay in the card and its toolbar opens at its words", async ({
  page,
}) => {
  await open(page, "host=shadow");
  await inner(page).click();
  await page.keyboard.press("End");
  await page.keyboard.type(" too");
  await expect(inner(page)).toHaveText("inside words too");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(inner(page)).not.toHaveText("inside words too");
  expect(await types(page)).toEqual(["before", "island", "between", "island", "after"]);
  await inner(page)
    .locator("p")
    .dblclick({ position: { x: 12, y: 10 } });
  await expect(bubble(page)).toHaveCount(1);
  await settled(page);
  const words = await box(inner(page).locator("p"));
  const bar = await box(bubble(page));
  expect(Math.min(Math.abs(words.top - bar.bottom), Math.abs(bar.top - words.bottom))).toBeLessThan(
    20,
  );
  await page.keyboard.press("Escape");
  await expect(card(page)).toHaveAttribute("data-selected", "");
});
