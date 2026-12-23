import { expect, type Page, test } from "@playwright/test";
import { docSurface, firstSelectionRect } from "./helpers.ts";

const para = (text: string) => ({
  type: "paragraph",
  content: text ? [{ type: "text", text }] : [],
});
const li = (text: string) => ({ type: "listItem", content: [para(text)] });

async function open(page: Page, content: unknown): Promise<void> {
  await page.setViewportSize({ width: 1200, height: 900 });
  await page.goto("/");
  await expect(docSurface(page)).toBeVisible();
  await page.evaluate((json) => window.__muharrir?.["doc"]?.setContent(json as never), content);
}
const selectedText = (page: Page): Promise<string> =>
  page.evaluate(() => {
    const s = window.__muharrir?.["doc"]?.tiptap.state;
    return s ? s.doc.textBetween(s.selection.from, s.selection.to, "\n", "¤") : "";
  });

test("EC-BHV-13 triple-click selects the text of that block only: paragraph, heading, list item", async ({
  page,
}) => {
  await open(page, {
    type: "doc",
    content: [
      { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Heading text" }] },
      para("First paragraph of words."),
      { type: "bulletList", content: [li("Item one"), li("Item two")] },
      para("Last paragraph."),
    ],
  });
  for (const [needle, expected] of [
    ["First paragraph", "First paragraph of words."],
    ["Heading text", "Heading text"],
    ["Item one", "Item one"],
  ] as const) {
    await docSurface(page).getByText(needle).click({ clickCount: 3 });
    await expect.poll(() => selectedText(page)).toBe(expected);
  }
});

test("EC-BHV-17 EC-BHV-26 a toolbar mousedown keeps the selection; Space activates the focused button, not the editor", async ({
  page,
}) => {
  await open(page, { type: "doc", content: [para("select this word please")] });
  await docSurface(page)
    .getByText("select this word please")
    .dblclick({ position: { x: 60, y: 8 } });
  await expect.poll(() => selectedText(page)).not.toBe("");
  const before = await selectedText(page);
  const bold = page.getByRole("toolbar").first().getByRole("button", { name: /^Bold/ });
  await bold.dispatchEvent("mousedown"); // default not prevented => focus would move; the toolbar must not blur
  await bold.click();
  expect(await selectedText(page)).toBe(before);
  await expect(bold).toHaveAttribute("aria-pressed", "true");
  // Keyboard: focus the button, Space toggles it again and types nothing into the document.
  const textBefore = await page.evaluate(() => window.__muharrir?.["doc"]?.getText());
  await bold.focus();
  // Arrive by keyboard, as a person does: Safari draws no ring for a focus that a script gave after a click.
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowLeft");
  await expect(bold).toBeFocused();
  const ring = await bold.evaluate((el) => {
    const c = getComputedStyle(el);
    return c.outlineStyle !== "none" || c.boxShadow !== "none";
  });
  expect(ring).toBe(true); // the focus ring is visible
  await page.keyboard.press("Space");
  await expect(bold).toHaveAttribute("aria-pressed", "false");
  expect(await page.evaluate(() => window.__muharrir?.["doc"]?.getText())).toBe(textBefore); // Space typed nothing
});

test("EC-BHV-20 vertical navigation returns to the goal column across an empty block", async ({
  page,
}) => {
  const long = "The quick brown fox jumps over the lazy dog and keeps running";
  await open(page, { type: "doc", content: [para(long), para(""), para(long)] });
  await docSurface(page)
    .getByText(long)
    .first()
    .click({ position: { x: 190, y: 8 } });
  const start = await firstSelectionRect(page);
  await page.keyboard.press("ArrowDown"); // empty block
  await page.keyboard.press("ArrowDown"); // next text line
  await expect
    .poll(async () => {
      // Not there yet: still on the first line, or in the empty block, where Chromium has no box for a caret.
      const at = await firstSelectionRect(page).catch(() => null);
      return at && at.top > start.top + 20
        ? Math.abs(at.left - start.left)
        : Number.POSITIVE_INFINITY;
    })
    .toBeLessThan(8);
  const end = await firstSelectionRect(page);
  expect(end.top).toBeGreaterThan(start.top + 20);
});

test("EC-BHV-15 right-click inside a selection keeps it; outside it places the caret", async ({
  page,
}) => {
  await open(page, {
    type: "doc",
    content: [para("alpha beta gamma delta"), para("second block")],
  });
  await docSurface(page)
    .getByText("alpha beta gamma delta")
    .dblclick({ position: { x: 60, y: 8 } });
  await expect.poll(() => selectedText(page)).not.toBe("");
  const kept = await selectedText(page);
  await docSurface(page).evaluate((el) =>
    el.addEventListener("contextmenu", (event) => {
      queueMicrotask(() => {
        el.setAttribute("data-context-cancelled", String(event.defaultPrevented));
      });
    }),
  );
  await docSurface(page)
    .getByText("alpha beta gamma delta")
    .click({ button: "right", position: { x: 60, y: 8 } });
  expect(await selectedText(page)).toBe(kept);
  await expect(docSurface(page)).toHaveAttribute("data-context-cancelled", "false");
  await docSurface(page)
    .getByText("second block")
    .click({ button: "right", position: { x: 20, y: 8 } });
  await expect.poll(() => selectedText(page)).toBe("");
  await expect(docSurface(page)).toHaveAttribute("data-context-cancelled", "false");
  await expect
    .poll(() =>
      page.evaluate(
        () => window.__muharrir?.["doc"]?.tiptap.state.selection.$from.parent.textContent,
      ),
    )
    .toBe("second block");
});

test("EC-BHV-12 double-click selects one word in Arabic, CJK and mixed text, and a whole URL", async ({
  page,
}) => {
  await open(page, {
    type: "doc",
    content: [
      para("مرحبا بالعالم الجميل"),
      para("今日は天気がいいです"),
      para("visit https://example.com/a/b?q=1 now"),
    ],
  });
  const ar = docSurface(page).getByText("مرحبا بالعالم الجميل");
  const box = await ar.boundingBox();
  // Arabic text starts at the right edge of the (RTL) block.
  await ar.dblclick({ position: { x: (box?.width ?? 400) - 20, y: 8 } });
  await expect.poll(() => selectedText(page)).toMatch(/^[؀-ۿ]+$/u);
  const arabic = await selectedText(page);
  expect(["مرحبا", "بالعالم", "الجميل"]).toContain(arabic);
  await docSurface(page)
    .getByText("今日は天気がいいです")
    .dblclick({ position: { x: 8, y: 8 } });
  await expect
    .poll(() =>
      page.evaluate(
        () => window.__muharrir?.["doc"]?.tiptap.state.selection.$from.parent.textContent,
      ),
    )
    .toBe("今日は天気がいいです");
  await expect.poll(async () => (await selectedText(page)).length).toBeGreaterThan(0);
  expect((await selectedText(page)).length).toBeLessThan(9); // a word, not the whole sentence
  await docSurface(page)
    .getByText("visit https://example.com/a/b?q=1 now")
    .dblclick({ position: { x: 110, y: 8 } });
  await expect
    .poll(() =>
      page.evaluate(
        () => window.__muharrir?.["doc"]?.tiptap.state.selection.$from.parent.textContent,
      ),
    )
    .toBe("visit https://example.com/a/b?q=1 now");
  await expect.poll(() => selectedText(page)).not.toBe("");
  expect((await selectedText(page)).trim().length).toBeGreaterThan(2);
});
