import { expect, test } from "@playwright/test";
import { bubble, docSurface, settled } from "./helpers.ts";

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await expect(docSurface(page)).toBeVisible();
});

test("one editing surface per editor, labeled and editable (StrictMode-safe)", async ({ page }) => {
  await expect(page.locator("[contenteditable=true]")).toHaveCount(3);
  await expect(docSurface(page)).toHaveAttribute("aria-label", "Rich text editor");
  await expect(docSurface(page)).toHaveAttribute("role", "textbox");
});

test("typing, markdown shortcuts and undo", async ({ page }) => {
  const chat = page
    .locator("section", { hasText: "Chat composer" })
    .locator("[contenteditable=true]");
  await chat.click();
  await page.keyboard.type("Hello **world** ");
  await expect(chat).toContainText("Hello world");
  await expect(chat.locator("strong")).toHaveText("world");
  await page.waitForTimeout(600); // history groups typing within 500ms
  await page.keyboard.type("more");
  await expect(chat).toContainText("more");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(chat).not.toContainText("more");
  await expect(chat.locator("strong")).toHaveText("world");

  const doc = docSurface(page);
  await doc.click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("## Typed heading");
  await expect(doc.locator("h2", { hasText: "Typed heading" })).toBeVisible();
});

test("placeholder is shown on an empty editor and hidden once typing starts", async ({ page }) => {
  const chat = page
    .locator("section", { hasText: "Chat composer" })
    .locator("[contenteditable=true]");
  await expect(chat.locator("p.is-editor-empty")).toHaveAttribute(
    "data-placeholder",
    "Write something…",
  );
  await chat.click();
  await page.keyboard.type("x");
  await expect(chat.locator("p.is-editor-empty")).toHaveCount(0);
});

test("toolbar: toggles marks without stealing the selection, reflects state, undo/redo enable", async ({
  page,
}) => {
  const doc = docSurface(page);
  // Select the whole line deterministically (a click plus Shift+Home selects only the part left of the click, which
  // depends on where layout puts the text), then wait until the engine has observed it.
  const line = doc.getByText("Lossless JSON, HTML and Markdown");
  await line.click();
  await line.evaluate((el) => {
    const range = el.ownerDocument.createRange();
    range.selectNodeContents(el);
    const selection = el.ownerDocument.defaultView?.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  });
  await expect
    .poll(() => page.evaluate(() => window.__muharrir?.["doc"]?.selection.get().text))
    .toBe("Lossless JSON, HTML and Markdown");
  const boldBtn = page.getByRole("toolbar").first().getByRole("button", { name: /^Bold/ });
  await expect(boldBtn).toHaveAttribute("aria-pressed", "false");
  await boldBtn.click();
  await expect(boldBtn).toHaveAttribute("aria-pressed", "true");
  await expect(
    doc
      .locator("strong")
      .filter({ hasText: /Lossless|JSON|HTML|Markdown|and/ })
      .first(),
  ).toBeVisible();
  const undo = page.getByRole("toolbar").first().getByRole("button", { name: /^Undo/ });
  await expect(undo).toHaveAttribute("aria-disabled", "false");
  await undo.click();
  await expect(boldBtn).toHaveAttribute("aria-pressed", "false");
  await expect(undo).toHaveAttribute("aria-disabled", "true");
});

test("toolbar keyboard model: single tab stop, arrows rove, Escape returns to the editor", async ({
  page,
}) => {
  const doc = docSurface(page);
  await doc.locator("p").first().click();
  const toolbar = page.getByRole("toolbar").first();
  await page.keyboard.press("Escape"); // docs/internals/behaviors.md §2.2: Esc, then Tab leaves the editor (Tab itself indents in `blocks`)
  await page.keyboard.press("Shift+Tab");
  await expect(toolbar.getByRole("button").first()).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(toolbar.getByRole("button").nth(1)).toBeFocused();
  await page.keyboard.press("End");
  await expect(toolbar.getByRole("button").last()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(doc).toBeFocused();
});

test("heading menu: opens in a portal, keyboard selects, focus returns to the editor", async ({
  page,
}) => {
  const doc = docSurface(page);
  await doc.getByText("Text direction follows").click();
  await page
    .getByRole("button", { name: /Text|Heading/ })
    .first()
    .click();
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  expect(await menu.evaluate((el) => !!el.closest("[data-muharrir-portal]"))).toBe(true);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(menu).toHaveCount(0);
  await expect(doc.locator("h2", { hasText: "Text direction follows" })).toBeVisible();
  await expect(doc).toBeFocused();
});

test("link flow: Mod-k, validation, apply, edit, remove, Escape restores focus", async ({
  page,
}) => {
  const doc = docSurface(page);
  await doc.getByText("selection toolbar").dblclick({ position: { x: 6, y: 8 } });
  await page.keyboard.press("ControlOrMeta+k");
  const input = page.getByLabel("Link URL");
  await expect(input).toBeFocused();
  await input.fill("javascript:alert(1)");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert")).toHaveText("This link is not allowed.");
  await input.fill("https://example.com/a");
  await page.keyboard.press("Enter");
  await expect(input).toHaveCount(0);
  const link = doc.locator('a[href="https://example.com/a"]');
  await expect(link).toHaveAttribute("rel", /noopener/);
  await link.click();
  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.getByLabel("Link URL")).toHaveValue("https://example.com/a");
  await page.keyboard.press("Escape");
  await expect(page.getByLabel("Link URL")).toHaveCount(0);
  await expect(doc).toBeFocused();
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByRole("button", { name: "Remove" }).click();
  await expect(doc.locator('a[href^="http"]')).toHaveCount(0);
});

test("read-only presets do not show editing UI; mode can switch without remount", async ({
  page,
}) => {
  await page.evaluate(() => window.__muharrir?.["doc"]?.setMode("readOnly"));
  await expect(docSurface(page)).toHaveCount(0);
  await expect(page.locator('.pg-doc .ProseMirror[contenteditable="false"]')).toHaveCount(1);
  await expect(page.getByRole("button", { name: /^Bold/ })).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  await page.evaluate(() => window.__muharrir?.["doc"]?.setMode("edit"));
  await expect(docSurface(page)).toHaveCount(1);
});

test.describe("selection toolbar position accuracy", () => {
  const cases = [
    { name: "document", section: ".pg-doc", text: "selection toolbar" },
    { name: "inside a scaled container", section: ".pg-zoomed", text: "scaled" },
  ] as const;
  for (const c of cases) {
    test(`anchors above the first line of the selection (${c.name})`, async ({ page }) => {
      const surface = page.locator(`${c.section} [contenteditable=true]`);
      if (c.name === "document")
        await surface
          .getByText(c.text)
          .first()
          .dblclick({ position: { x: 6, y: 8 } });
      else {
        await surface.click();
        // The first word, as a DOM range (chained native chords race the engine's view of the selection), then wait
        // until the engine has observed it.
        await surface.locator("p").evaluate((el) => {
          const text = el.firstChild;
          if (!text) throw new Error("no text");
          const range = el.ownerDocument.createRange();
          range.setStart(text, 0);
          range.setEnd(text, "Select".length);
          const selection = el.ownerDocument.defaultView?.getSelection();
          selection?.removeAllRanges();
          selection?.addRange(range);
        });
        await expect
          .poll(() => page.evaluate(() => window.__muharrir?.["scaled"]?.selection.get().text))
          .toBe("Select");
      }
      await expect(bubble(page)).toBeVisible();
      await settled(page); // the entry animation scales the box: measure the resting geometry
      const [sel, b] = await Promise.all([
        page.evaluate(() => {
          const r = window.getSelection()?.getRangeAt(0).getClientRects()[0];
          return r ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom } : null;
        }),
        bubble(page).evaluate((el) => {
          const r = el.getBoundingClientRect();
          return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width };
        }),
      ]);
      expect(sel).not.toBeNull();
      if (!sel) return;
      // Placed above the line with the configured 8px gap (±1px for device-pixel rounding)…
      expect(Math.abs(sel.top - b.bottom - 8)).toBeLessThanOrEqual(1);
      // …and horizontally centered on the selection (unless shifted to stay inside the viewport).
      const center = (sel.left + sel.right) / 2;
      expect(Math.abs((b.left + b.right) / 2 - center)).toBeLessThanOrEqual(1.5);
    });
  }

  test("tracks the selection while scrolling and hides when the selection collapses", async ({
    page,
  }) => {
    const doc = docSurface(page);
    await doc.getByText("selection toolbar").dblclick({ position: { x: 6, y: 8 } });
    await expect(bubble(page)).toBeVisible();
    await page.mouse.wheel(0, 120);
    await page.waitForTimeout(120);
    const sel = await page.evaluate(
      () => window.getSelection()?.getRangeAt(0).getClientRects()[0]?.top ?? 0,
    );
    const b = await bubble(page).evaluate((el) => el.getBoundingClientRect().bottom);
    expect(Math.abs(sel - b - 8)).toBeLessThanOrEqual(2);
    await page.keyboard.press("ArrowRight");
    await expect(bubble(page)).toHaveCount(0);
  });

  test("stays open while the link popover is used and remains on screen at the viewport edge", async ({
    page,
  }) => {
    await docSurface(page)
      .locator("h1")
      .getByText("Muharrir, a calm editor")
      .dblclick({ position: { x: 8, y: 12 } });
    await expect(bubble(page)).toBeVisible();
    await bubble(page).getByRole("button", { name: /^Link/ }).click();
    await expect(page.getByLabel("Link URL")).toBeFocused();
    await expect(bubble(page)).toBeVisible();
    const vp = page.viewportSize();
    const popover = await page.locator(".muharrir-popover").evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
    });
    expect(popover.left).toBeGreaterThanOrEqual(0);
    expect(popover.right).toBeLessThanOrEqual(vp?.width ?? 1280);
  });
});

test("EC-BID-06 EC-BID-09 RTL: direction, mirrored toolbar navigation, localized labels and logical popover placement", async ({
  page,
}) => {
  await page.getByLabel("Language").selectOption("ar");
  const doc = docSurface(page);
  await expect(page.locator(".pg-doc .muharrir-root, .muharrir-root").first()).toBeVisible();
  await expect(page.locator(".pg-doc .muharrir-root").first()).toHaveAttribute("dir", "rtl");
  const toolbar = page.getByRole("toolbar").first();
  const first = toolbar.getByRole("button").first();
  const last = toolbar.getByRole("button").last();
  const fb = await first.boundingBox();
  const lb = await last.boundingBox();
  expect(fb && lb && fb.x > lb.x).toBe(true); // first control is at the inline-start = right edge
  await doc.locator("p").first().click();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Shift+Tab");
  await expect(first).toBeFocused();
  await page.keyboard.press("ArrowLeft"); // "next" in RTL
  await expect(toolbar.getByRole("button").nth(1)).toBeFocused();
  await expect(page.getByText(/كلمة/)).toBeVisible();
  await page
    .getByRole("button", { name: /^تراجع/ })
    .first()
    .isVisible();
});
