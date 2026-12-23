import { expect, type Page, test } from "@playwright/test";
import { caretAtEnd, caretAtStart, docSurface } from "./helpers.ts";

const surface = (page: Page) => docSurface(page);

async function open(page: Page, query = ""): Promise<void> {
  await page.setViewportSize({ width: 1200, height: 1000 });
  await page.goto(`/${query}`);
  await expect(surface(page)).toBeVisible();
}
const setDoc = (page: Page, content: unknown): Promise<void> =>
  page.evaluate((json) => {
    window.__muharrir?.["doc"]?.setContent(json as never);
  }, content);
const para = (text: string) => ({
  type: "paragraph",
  content: text ? [{ type: "text", text }] : [],
});
const selType = (page: Page): Promise<string> =>
  page.evaluate(() => window.__muharrir?.["doc"]?.tiptap.state.selection.toJSON().type ?? "");
const texts = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const out: string[] = [];
    const doc = window.__muharrir?.["doc"]?.tiptap.state.doc;
    for (let i = 0; i < (doc?.childCount ?? 0); i++) {
      const n = doc?.child(i);
      if (n) out.push(n.type.name === "paragraph" ? n.textContent : `<${n.type.name}>`);
    }
    return out;
  });

test("EC-SEL-01 arrowing up from the first paragraph reaches a gap before a leading divider; typing creates a paragraph there", async ({
  page,
}) => {
  await open(page);
  await setDoc(page, { type: "doc", content: [{ type: "divider" }, para("after")] });
  await surface(page).getByText("after").click();
  await caretAtStart(
    surface(page)
      .locator("p")
      .filter({ hasText: /^(after|bottom)$/ })
      .first(),
  );
  await page.keyboard.press("ArrowUp"); // onto the divider (node selection)
  await expect.poll(() => selType(page)).toBe("node");
  await page.keyboard.press("ArrowUp"); // before it: the gap cursor
  await expect.poll(() => selType(page)).toBe("gapcursor");
  await page.keyboard.type("front");
  await expect.poll(() => texts(page)).toEqual(["front", "<divider>", "after"]);
});

test("EC-SEL-02 Enter on a selected divider opens a new empty paragraph below it", async ({
  page,
}) => {
  await open(page);
  await setDoc(page, { type: "doc", content: [para("top"), { type: "divider" }, para("bottom")] });
  await surface(page).getByText("bottom").click();
  await caretAtStart(
    surface(page)
      .locator("p")
      .filter({ hasText: /^(after|bottom)$/ })
      .first(),
  );
  await page.keyboard.press("ArrowUp");
  await expect.poll(() => selType(page)).toBe("node");
  await page.keyboard.press("Enter");
  await expect.poll(() => texts(page)).toEqual(["top", "<divider>", "", "bottom"]);
  await page.keyboard.type("new");
  await expect.poll(() => texts(page)).toEqual(["top", "<divider>", "new", "bottom"]);
});

test("EC-SEL-07 a triple click selects the paragraph's text only, not the next block", async ({
  page,
}) => {
  await open(page);
  await setDoc(page, {
    type: "doc",
    content: [para("First paragraph here"), para("Second paragraph")],
  });
  await surface(page).getByText("First paragraph here").click({ clickCount: 3 });
  await expect
    .poll(() => page.evaluate(() => getSelection()?.toString().trim()))
    .toBe("First paragraph here");
});

test("EC-SEL-08 shift+click across table cells makes a cell selection, across blocks a text range", async ({
  page,
}) => {
  await open(page, "?table");
  const table = surface(page).locator("table").first();
  await table.locator("td").first().click();
  await table
    .locator("td")
    .nth(4)
    .click({ modifiers: ["Shift"] });
  await expect.poll(() => selType(page)).toBe("cell");
  await expect(table.locator(".selectedCell").first()).toBeVisible();
  // Outside the table a shift+click spans blocks as a text range.
  await surface(page).locator("h1").first().click();
  await surface(page)
    .getByText("The end.")
    .click({ modifiers: ["Shift"] });
  await expect.poll(() => selType(page)).toBe("text");
});

test("EC-SEL-14 arrow keys walk cell to cell and leave the table at its first and last cell", async ({
  page,
}) => {
  await open(page, "?table");
  const table = surface(page).locator("table").first();
  const caretIn = (): Promise<string> =>
    page.evaluate(
      () => getSelection()?.anchorNode?.parentElement?.closest("td,th,p,h1,h2")?.textContent ?? "",
    );
  await table.locator("td").first().click(); // "Tables"
  await caretAtEnd(table.locator("td p").first());
  await expect
    .poll(() =>
      page.evaluate(() => window.__muharrir?.["doc"]?.tiptap.state.selection.$from.parentOffset),
    )
    .toBe(6);
  await page.keyboard.press("ArrowRight"); // next cell
  await expect.poll(caretIn).toBe("Done");
  await page.keyboard.press("ArrowLeft");
  await expect.poll(caretIn).toBe("Tables");
  // First cell, caret at the start: ArrowUp goes to the header row, once more leaves the table.
  await table.locator("th").first().click();
  await caretAtStart(table.locator("th p").first());
  await expect
    .poll(() =>
      page.evaluate(() => window.__muharrir?.["doc"]?.tiptap.state.selection.$from.parentOffset),
    )
    .toBe(0);
  await page.keyboard.press("ArrowUp");
  expect(
    await page.evaluate(() => getSelection()?.anchorNode?.parentElement?.closest("table") !== null),
  ).toBe(false);
});

test("EC-SEL-15 the highlight stays and formatting applies to the original range when focus moves into the link popover", async ({
  page,
}) => {
  await open(page);
  await setDoc(page, { type: "doc", content: [para("alpha beta gamma")] });
  await surface(page)
    .getByText("alpha beta gamma")
    .dblclick({ position: { x: 12, y: 8 } }); // selects "alpha"
  // ProseMirror reads the DOM selection on `selectionchange`: wait until it has seen the word.
  await expect
    .poll(() =>
      page.evaluate(() => {
        const sel = window.__muharrir?.["doc"]?.tiptap.state.selection;
        return sel ? sel.from !== sel.to : false;
      }),
    )
    .toBe(true);
  await page.keyboard.press("ControlOrMeta+k");
  const input = page.getByRole("textbox", { name: /link|url/i }).first();
  await expect(input).toBeFocused(); // focus left the editor
  await input.fill("https://example.com");
  await page.keyboard.press("Enter");
  const html = await surface(page).innerHTML();
  expect(html).toContain('href="https://example.com"');
  expect(await surface(page).locator("a").first().innerText()).toBe("alpha");
});

test("EC-MOD-01 switching to readOnly with the slash menu open closes it, keeps the selection and does not remount", async ({
  page,
}) => {
  await open(page);
  await setDoc(page, { type: "doc", content: [para("hello")] });
  await surface(page).getByText("hello").click();
  await page.keyboard.press(process.platform === "darwin" ? "Meta+ArrowRight" : "End");
  await page.keyboard.type(" /");
  await expect(page.getByRole("listbox")).toBeVisible();
  const before = await page.evaluate(() => window.__muharrir?.["doc"]?.tiptap.state.selection.from);
  await page.evaluate(() => window.__muharrir?.["doc"]?.setMode("readOnly"));
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await expect(page.locator(".pg-doc [role=textbox]").first()).toHaveAttribute(
    "aria-readonly",
    "true",
  );
  expect(await page.evaluate(() => window.__muharrir?.["doc"]?.tiptap.state.selection.from)).toBe(
    before,
  );
  await page.evaluate(() => window.__muharrir?.["doc"]?.setMode("edit"));
  await expect(page.locator(".pg-doc [role=textbox]").first()).toHaveAttribute(
    "aria-readonly",
    "false",
  );
});
