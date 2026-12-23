import { expect, type Page, test } from "@playwright/test";
import { docSurface, settled } from "./helpers.ts";

/**
 * EC-BHV-18: a press outside an overlay closes it, and only that. A press inside its own portal, inside a shadow tree,
 * or in another editor on the page behaves by where the press really landed (`composedPath`), and a press inside a
 * foreign iframe (which never reaches this document) closes it through the window losing focus.
 */

const popover = (page: Page) => page.locator(".muharrir-popover");

/** Select the words of the first paragraph of `who`'s editor and open the link popover. */
async function openPopover(page: Page, who: string): Promise<void> {
  await page.evaluate((id) => {
    const e = window.__muharrir?.[id];
    const view = e?.tiptap.view;
    if (!e || !view) throw new Error("no editor");
    let hit: { from: number; to: number } | null = null;
    view.state.doc.descendants((node, pos) => {
      if (hit || !node.isText || !node.text) return;
      hit = { from: pos, to: pos + Math.min(node.text.length, 5) };
    });
    if (!hit) throw new Error("no text");
    view.focus();
    e.tiptap.commands.setTextSelection(hit);
  }, who);
  await page.keyboard.press("ControlOrMeta+k");
  await expect(popover(page)).toBeVisible();
  await settled(page);
}

async function single(page: Page): Promise<void> {
  await page.goto("/");
  await expect(docSurface(page)).toBeVisible();
}

test("EC-BHV-18 EC-OVL-07 a press inside the overlay's own portal keeps it, a press anywhere else on the page closes it", async ({
  page,
}) => {
  await single(page);
  await openPopover(page, "doc");
  await popover(page).locator("input").first().click();
  await expect(popover(page)).toBeVisible();
  await page
    .locator("h1")
    .first()
    .click({ position: { x: 4, y: 4 } });
  await expect(popover(page)).toHaveCount(0);
});

test("EC-BHV-18 EC-OVL-07 inside a shadow tree the retargeted press is read through its real path", async ({
  page,
  browserName,
}) => {
  test.skip(
    browserName !== "chromium",
    "Shadow DOM is verified in Chromium only (docs/internals/platforms.md §7)",
  );
  await page.goto("/shadow.html");
  await expect(page.locator(".muharrir-prose[contenteditable=true]")).toBeVisible();
  await openPopover(page, "doc");
  await popover(page).locator("input").first().click();
  await expect(popover(page)).toBeVisible();
  await page.locator("#outside").click();
  await expect(popover(page)).toHaveCount(0);
});

test("EC-BHV-18 EC-OVL-07 a press inside a foreign iframe closes the overlay (the window loses focus to the frame)", async ({
  page,
}) => {
  await single(page);
  await page.evaluate(() => {
    const frame = document.createElement("iframe");
    frame.id = "foreign";
    frame.setAttribute(
      "style",
      "position:fixed;inset-block-end:8px;inset-inline-end:8px;inline-size:200px;block-size:120px",
    );
    frame.srcdoc = '<button id="b" style="inline-size:100%;block-size:100%">frame</button>';
    document.body.append(frame);
  });
  const frame = page.frameLocator("#foreign");
  await expect(frame.locator("#b")).toBeVisible();
  await openPopover(page, "doc");
  await frame.locator("#b").click();
  await expect(popover(page)).toHaveCount(0);
});

test("EC-BHV-18 EC-OVL-07 with two editors on the page a press in the other one closes this one's overlay and nothing else", async ({
  page,
}) => {
  await page.goto("/collab.html?diagnostics");
  const editors = page.locator(".muharrir-prose[contenteditable=true]");
  await expect(editors).toHaveCount(2);
  const ids = await page.evaluate(() => Object.keys(window.__muharrir ?? {}));
  expect(ids.length).toBe(2);
  await openPopover(page, ids[0] as string);
  await popover(page).locator("input").first().click();
  await expect(popover(page)).toHaveCount(1);
  await editors.nth(1).locator("p").first().click();
  await expect(popover(page)).toHaveCount(0);
  // The other editor kept its own document and focus: it is the one being typed in.
  await page.keyboard.type("x");
  await expect(editors.nth(1)).toContainText("x");
});
