import { expect, type Page, test } from "@playwright/test";
import { caretAtEnd, caretAtStart, rect } from "./helpers.ts";

const log = (page: Page) => page.getByLabel("Log");
const surfaces = (page: Page) => page.locator("[contenteditable=true]");

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 700 });
});

test("EC-NST-14 useNestedEditor: intent waits for a click, eager is live, visible mounts when scrolled near", async ({
  page,
}) => {
  await page.goto("/nested.html");
  await expect(surfaces(page)).toHaveCount(1); // eager only
  const intent = page.getByRole("textbox", { name: "Note intent" });
  await expect(intent).toHaveAttribute("data-status", "idle");
  await intent.click();
  await expect(surfaces(page)).toHaveCount(2);
  await expect(page.locator("[contenteditable=true]:focus")).toHaveCount(1);
  await page.keyboard.type("!");
  await expect(log(page)).toContainText("intent:change");
  // The far frame is created only when it nears the viewport.
  await expect(page.getByRole("textbox", { name: "Note visible" })).toHaveAttribute(
    "data-status",
    "idle",
  );
  await page.getByRole("textbox", { name: "Note visible" }).scrollIntoViewIfNeeded();
  await expect(surfaces(page)).toHaveCount(3);
});

test("EC-NST-14 keyboard: Enter on the static surface opens it with the caret in it", async ({
  page,
}) => {
  await page.goto("/nested.html");
  const intent = page.getByRole("textbox", { name: "Note intent" });
  await intent.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("[contenteditable=true]:focus")).toHaveCount(1);
  await page.keyboard.type("x");
  await expect(page.locator("[contenteditable=true]:focus")).toContainText("x");
});

test("EC-NST-14 opening a nested editor moves nothing: the static text and the live one share a box", async ({
  page,
}) => {
  for (const query of ["", "?rtl"]) {
    await page.goto(`/nested.html${query}`);
    const frame = page.locator("section[aria-label='Frame intent']");
    const text = frame.locator("p").first();
    const places = async () => [await rect(frame), await rect(text)];
    const before = await places();
    await text.click();
    await expect(frame.locator("[contenteditable=true]")).toBeFocused();
    expect(await places()).toEqual(before);
  }
});

/** ProseMirror reads the DOM caret on `selectionchange`: let it settle before the next key (a human is never this fast). */
const caretAt = async (page: Page, offset: number): Promise<void> => {
  await expect
    .poll(() =>
      page.evaluate(() => {
        const selection = window.getSelection();
        const node = selection?.anchorNode;
        const block = (node instanceof Element ? node : node?.parentElement)?.closest("p");
        if (!node || !block || !selection) return -1;
        const range = document.createRange();
        range.selectNodeContents(block);
        range.setEnd(node, selection.anchorOffset);
        return range.toString().length;
      }),
    )
    .toBe(offset);
  await expect
    .poll(() =>
      page.evaluate(
        () => window.__muharrir?.["eager"]?.tiptap.state.selection.$from.parentOffset ?? -1,
      ),
    )
    .toBe(offset);
};

test("EC-NST-03/05 the edges and Esc flush the child and hand focus back to the host (LTR and RTL)", async ({
  page,
}) => {
  for (const rtl of [false, true]) {
    await page.goto(`/nested.html?diagnostics${rtl ? "&rtl" : ""}`);
    const eager = page.locator("section[aria-label='Frame eager'] [contenteditable=true]");
    await eager.click();
    await caretAtEnd(eager.locator("p").first());
    await caretAt(page, 10);
    // Logical "back" at the end of the text moves the caret inside; it never leaves.
    await page.keyboard.press(rtl ? "ArrowRight" : "ArrowLeft");
    await caretAt(page, rtl ? 10 : 9);
    await expect(log(page)).not.toContainText("eager:exit");
    await caretAtEnd(eager.locator("p").first());
    await caretAt(page, 10);
    await page.keyboard.press("ArrowDown");
    await expect(log(page)).toContainText("eager:exit:after");
    await caretAtStart(eager.locator("p").first());
    await caretAt(page, 0);
    await page.keyboard.press("ArrowUp");
    await expect(log(page)).toContainText("eager:exit:before");
    await page.keyboard.press("Escape");
    await expect(log(page)).toContainText("eager:exit:escape");
  }
});
