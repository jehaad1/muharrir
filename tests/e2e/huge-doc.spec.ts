import { expect, type Page, test } from "@playwright/test";

/** The platform's "go to the end / start of the document" chord (macOS has no Ctrl+End). */
const mac = process.platform === "darwin";
const END = mac ? "Meta+ArrowDown" : "Control+End";
const START = mac ? "Meta+ArrowUp" : "Control+Home";

const state = (page: Page) =>
  page.evaluate(() => {
    const e = window.__perf.editor;
    if (!e) throw new Error("no editor");
    const { doc, selection } = e.tiptap.state;
    let lastText = -1;
    let firstText = -1;
    doc.descendants((node, pos) => {
      if (node.isTextblock) {
        if (firstText < 0) firstText = pos;
        lastText = pos;
      }
      return !node.isTextblock;
    });
    return {
      from: selection.from,
      lastStart: lastText + 1,
      lastEnd: lastText + (doc.nodeAt(lastText)?.nodeSize ?? 0) - 1,
      firstStart: firstText + 1,
      size: doc.content.size,
    };
  });

test.describe("EC-SEL-05 · document start and end in a 10,000-block document", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/perf.html?blocks=10000");
    await page.waitForFunction(() => window.__perf?.paintMs > 0, undefined, { timeout: 120_000 });
    await page.locator("[contenteditable=true] p").first().click();
  });

  test("the end chord puts the caret at the true end and typing lands in the last block", async ({
    page,
  }) => {
    await page.keyboard.press(END);
    await expect.poll(async () => (await state(page)).from).toBe((await state(page)).lastEnd);
    await page.keyboard.type("ZZEND");
    const s = await state(page);
    const tail = await page.evaluate(() => {
      const e = window.__perf.editor;
      const doc = e?.tiptap.state.doc;
      return doc?.textBetween(Math.max(0, doc.content.size - 40), doc.content.size, " ") ?? "";
    });
    expect(tail).toContain("ZZEND");
    expect(s.from).toBeGreaterThan(s.lastStart);
  });

  test("the start chord puts the caret at the true start and typing lands in the first block", async ({
    page,
  }) => {
    await page.keyboard.press(END);
    await page.keyboard.press(START);
    await expect.poll(async () => (await state(page)).from).toBe((await state(page)).firstStart);
    await page.keyboard.type("AASTART");
    const head = await page.evaluate(
      () => window.__perf.editor?.tiptap.state.doc.textBetween(0, 40, " ") ?? "",
    );
    expect(head).toContain("AASTART");
  });
});
