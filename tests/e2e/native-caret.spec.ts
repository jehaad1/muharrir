import { expect, type Page, test } from "@playwright/test";
import { docSurface } from "./helpers.ts";

/** Keys sent back to back, as a fast typist or a busy page delivers them: none waits for the page to answer. */
async function burst(page: Page, keys: readonly (readonly [string, number])[]): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await Promise.all(
    keys.flatMap(([key, code]) => {
      const text = key === "Enter" ? "\r" : key.length === 1 ? key : "";
      const event = { key, windowsVirtualKeyCode: code };
      return [
        cdp.send("Input.dispatchKeyEvent", {
          type: text ? "keyDown" : "rawKeyDown",
          ...event,
          ...(text ? { text } : {}),
        }),
        cdp.send("Input.dispatchKeyEvent", { type: "keyUp", ...event }),
      ];
    }),
  );
}

const lines = (page: Page): Promise<string[]> =>
  page.evaluate(() => (window.__muharrir?.["doc"]?.getText() ?? "").split("\n").filter(Boolean));

test.beforeEach(async ({ page, browserName }) => {
  test.skip(
    browserName !== "chromium",
    "Keys without a pause between them need CDP, which only Chromium has; the rule itself: packages/core/tests/native-caret.test.ts",
  );
  await page.goto("/");
  await expect(docSurface(page)).toBeVisible();
  await page.evaluate(() => {
    const editor = window.__muharrir?.["doc"];
    editor?.setContent({
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "first words" }] }],
    });
    editor?.focus("start");
  });
  await expect(docSurface(page)).toBeFocused();
});

const END = ["End", 35] as const;
const HOME = ["Home", 36] as const;

test("EC-SEL-21 End, Enter and a letter without a pause go after the text", async ({ page }) => {
  await burst(page, [END, ["Enter", 13], ["x", 88]]);
  await expect.poll(() => lines(page)).toEqual(["first words", "x"]);
});

test("EC-SEL-21 End and Backspace without a pause remove the last letter", async ({ page }) => {
  await burst(page, [END, ["Backspace", 8]]);
  await expect.poll(() => lines(page)).toEqual(["first word"]);
});

test("EC-SEL-21 Home and Delete without a pause remove the first letter", async ({ page }) => {
  await page.evaluate(() => window.__muharrir?.["doc"]?.focus("end"));
  // For 200 ms after focus ProseMirror takes a caret at the document's start for the browser's own reset and undoes it.
  await page.waitForTimeout(250);
  await burst(page, [HOME, ["Delete", 46]]);
  await expect.poll(() => lines(page)).toEqual(["irst words"]);
});
