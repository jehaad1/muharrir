import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { caretAtEnd, docSurface, settled } from "./helpers.ts";

const fixture = (name: string): string => readFileSync(`fixtures/clipboard/${name}`, "utf8");

// Real copy/paste and the Clipboard API share one system clipboard: these tests must not run in parallel.
test.describe.configure({ mode: "serial" });

/** Only Chromium lets a test read the system clipboard; every other test here hands its paste over in the event. */
const CLIPBOARD_ONLY = "Playwright can grant the clipboard permission in Chromium only";

test.beforeEach(async ({ context, page, browserName }) => {
  if (browserName === "chromium")
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.setViewportSize({ width: 1200, height: 1000 });
  await page.goto("/");
  await expect(docSurface(page)).toBeVisible();
});

/** Dispatch a real DOM `paste` event carrying the given flavors at the focused editor. */
async function pasteEvent(page: Page, data: Record<string, string>): Promise<void> {
  await page.evaluate((flavours) => {
    const dt = new DataTransfer();
    for (const [type, value] of Object.entries(flavours)) dt.setData(type, value);
    const target = document.body.querySelector<HTMLElement>(".pg-doc [contenteditable=true]");
    target?.dispatchEvent(
      new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }),
    );
  }, data);
}

const blocks = async (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const out: string[] = [];
    window.__muharrir?.["doc"]?.tiptap.state.doc.forEach((n) => {
      out.push(n.textContent);
    });
    return out;
  });

async function emptyLine(page: Page): Promise<void> {
  await caretAtEnd(docSurface(page).getByText("The end.").last());
  await expect
    .poll(() => page.evaluate(() => window.__muharrir?.["doc"]?.selection.edge()))
    .toBe("end");
  await page.keyboard.press("Enter");
  await expect
    .poll(() =>
      page.evaluate(
        () => window.__muharrir?.["doc"]?.tiptap.state.selection.$from.parent.textContent,
      ),
    )
    .toBe("");
}

test("EC-PST-01 pasting from Google Docs keeps structure and marks, drops the app's look", async ({
  page,
}) => {
  await emptyLine(page);
  await pasteEvent(page, {
    "text/html": fixture("google-docs.html"),
    "text/plain": "Quarterly plan",
  });
  const surface = docSurface(page);
  await expect(surface.locator("h1", { hasText: "Quarterly plan" })).toBeVisible();
  await expect(surface.locator("strong", { hasText: "Bold lead" })).toBeVisible();
  await expect(surface.locator("li li", { hasText: "Nested" })).toHaveCount(1);
  expect(await surface.evaluate((el) => /font-family|docs-internal/.test(el.innerHTML))).toBe(
    false,
  );
});

test("EC-PST-07 Markdown text becomes blocks; Mod-Shift-v pastes it literally", async ({
  page,
}) => {
  await emptyLine(page);
  const md = "## Plan\n\n- one\n- two\n\n**bold**";
  await pasteEvent(page, { "text/plain": md });
  await expect(docSurface(page).locator("h2", { hasText: "Plan" })).toBeVisible();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(docSurface(page).locator("h2", { hasText: "Plan" })).toHaveCount(0);
  // The paste event of Mod-Shift-v arrives between key-down and key-up.
  await page.keyboard.down(process.platform === "darwin" ? "Meta" : "Control");
  await page.keyboard.down("Shift");
  await page.keyboard.down("V");
  await pasteEvent(page, { "text/plain": md });
  await page.keyboard.up("V");
  await page.keyboard.up("Shift");
  await page.keyboard.up(process.platform === "darwin" ? "Meta" : "Control");
  await expect(docSurface(page)).toContainText("## Plan");
});

test("EC-LNK-08 pasting a URL over selected text wraps it in a link", async ({ page }) => {
  const word = docSurface(page).getByText("Select some text", { exact: false }).first();
  await word.dblclick({ position: { x: 10, y: 8 } });
  await pasteEvent(page, { "text/plain": "https://example.com/docs" });
  await expect(
    docSurface(page).locator('a[href="https://example.com/docs"]').first(),
  ).toBeVisible();
});

test("EC-CPY-01 real copy and paste round-trips a block through the Muharrir clipboard format", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", CLIPBOARD_ONLY);
  const before = await blocks(page);
  await docSurface(page).locator("p", { hasText: "The end." }).first().click({ clickCount: 3 });
  await page.keyboard.press("ControlOrMeta+c");
  // The system clipboard is written asynchronously: wait until it really holds the copy before pasting.
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toContain("The end.");
  await page.evaluate(() => window.__muharrir?.["doc"]?.focus("end")); // collapse the (block) selection to the end
  await page.keyboard.press("Enter");
  await page.keyboard.press("ControlOrMeta+v");
  // The paste event is delivered asynchronously by the browser: poll instead of reading the document immediately.
  await expect
    .poll(async () => (await blocks(page)).filter((t) => t === "The end.").length)
    .toBe(2);
  const after = await blocks(page);
  expect(after).toHaveLength(before.length + 1);
  const ids = await page.evaluate(() => {
    const out: string[] = [];
    window.__muharrir?.["doc"]?.tiptap.state.doc.descendants((n) => {
      if (typeof n.attrs["id"] === "string") out.push(n.attrs["id"] as string);
    });
    return out;
  });
  expect(new Set(ids).size).toBe(ids.length); // the copy got fresh ids
  await page.keyboard.press("ControlOrMeta+z"); // one undo step removes the pasted content
  expect((await blocks(page)).filter((t) => t === "The end.")).toHaveLength(1);
});

test("an oversized paste is refused with a visible, announced message", async ({ page }) => {
  await emptyLine(page);
  const before = await blocks(page);
  await pasteEvent(page, { "text/plain": "x".repeat(11 * 1024 * 1024) });
  const toast = page.locator(".muharrir-toast");
  await expect(toast).toBeVisible();
  await expect(toast).toHaveText(/too large/i);
  expect(await toast.getAttribute("role")).toBe("status");
  expect(await blocks(page)).toEqual(before);
  await settled(page);
  const { violations } = await new AxeBuilder({ page }).disableRules(["region"]).analyze();
  expect(violations.map((v) => v.id)).toEqual([]);
});

test("EC-CPY-03 the block menu copies a block as Markdown", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", CLIPBOARD_ONLY);
  const heading = docSurface(page).locator("h1").first();
  const box = await heading.boundingBox();
  if (!box) throw new Error("no heading");
  await page.mouse.move(box.x + 20, box.y + box.height / 2);
  await page.mouse.move(box.x + 24, box.y + box.height / 2);
  await page.getByRole("button", { name: /Drag to move/ }).click();
  await page.getByRole("menuitem", { name: "Copy as" }).click();
  await page.getByRole("menuitemradio", { name: "Copy as Markdown" }).click();
  await expect(page.locator(".muharrir-toast")).toHaveText(/Copied as markdown/i);
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toMatch(/^# Muharrir, a calm editor/);
});

test("EC-SEC-01 hostile HTML pasted in the browser stays inert", async ({ page }) => {
  await emptyLine(page);
  const payload =
    '<img src=x onerror="window.__pwned=1"><script>window.__pwned=2</script><a href="javascript:window.__pwned=3">go</a><svg onload="window.__pwned=4"></svg>';
  await pasteEvent(page, { "text/html": payload, "text/plain": "go" });
  await page.waitForTimeout(100);
  expect(
    await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned),
  ).toBeUndefined();
  const html = await docSurface(page).evaluate((el) => el.innerHTML);
  expect(html).not.toMatch(/onerror|<script|javascript:|<svg/i);
});
