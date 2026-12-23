import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { settled } from "./helpers.ts";

const card = (page: Page) => page.locator(".pg-doc .muharrir-island[data-nested=noteCard]").first();
const synced = (page: Page, index: number) =>
  page.locator(".pg-doc .muharrir-island[data-nested=syncedBlock]").nth(index);
const editable = (block: ReturnType<typeof card>) =>
  block.locator("[contenteditable=true]").first();

const storedText = (page: Page, docId: string): Promise<string> =>
  page.evaluate((id) => JSON.stringify(window.__nestedDocs?.get(id)?.doc ?? null), docId);

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 1400 });
  await page.goto("/?nested");
  await card(page).scrollIntoViewIfNeeded();
  await expect(editable(card(page))).toBeVisible();
});

test("EC-NST-31 a custom attr-storage block hosts a real editor and keeps its text in the node", async ({
  page,
}) => {
  await editable(card(page)).click();
  await page.keyboard.press("End");
  await page.keyboard.type(" plus notes");
  await expect
    .poll(() =>
      page.evaluate(() => {
        let doc = "";
        window.__muharrir?.["doc"]?.tiptap.state.doc.descendants((n) => {
          if (n.type.name === "noteCard") doc = JSON.stringify(n.attrs["doc"]);
        });
        return doc;
      }),
    )
    .toContain("plus notes");
  await expect(card(page)).toHaveAttribute("aria-label", "Note card");
});

test("EC-NST-33 a reference block loads its document from the store and writes edits back (debounced, flushed on Esc)", async ({
  page,
}) => {
  const block = synced(page, 0);
  await block.scrollIntoViewIfNeeded();
  await expect(editable(block)).toBeVisible();
  await expect(editable(block)).toContainText("Shared snippet");
  await editable(block).click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" edited");
  await page.keyboard.press("Escape"); // flushes the queued save
  await expect.poll(() => storedText(page, "plain")).toContain("edited");
  // The cached title in the parent node follows the document.
  await expect
    .poll(() =>
      page.evaluate(() => {
        const titles: unknown[] = [];
        window.__muharrir?.["doc"]?.tiptap.state.doc.descendants((n) => {
          if (n.type.name === "syncedBlock") titles.push(n.attrs["title"]);
        });
        return titles[0];
      }),
    )
    .toContain("Shared snippet");
});

test("EC-NST-34 a missing document shows a placeholder, not an error", async ({ page }) => {
  const ghost = page.locator(".pg-doc .muharrir-island[data-nested=syncedBlock]").last(); // document order: nested ones come before it
  await ghost.scrollIntoViewIfNeeded();
  await expect(ghost.locator("[data-status=missing]")).toHaveText(/not available/);
  await expect(ghost.locator("[contenteditable=true]")).toHaveCount(0);
});

test("EC-NST-12 a reference cycle (intro → loop → intro) ends in a 'circular reference' message", async ({
  page,
}) => {
  const intro = synced(page, 1);
  await intro.scrollIntoViewIfNeeded();
  await expect(intro).toContainText("Intro document.");
  await expect(intro.locator("[data-status=circular]")).toBeVisible();
  await expect(intro.locator("[data-status=circular]")).toHaveText(/Circular reference/);
});

test("EC-NST-18 a read-only parent makes reference blocks read-only; the page stays axe-clean", async ({
  page,
}) => {
  await page.evaluate(() => window.__muharrir?.["doc"]?.setMode("readOnly"));
  await expect(page.locator(".pg-doc .muharrir-island [contenteditable=true]")).toHaveCount(0);
  await settled(page);
  const { violations } = await new AxeBuilder({ page }).disableRules(["region"]).analyze();
  expect(
    violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join("|")}`),
  ).toEqual([]);
  await page.screenshot({ path: ".screenshots/nested-blocks/nested-blocks.png" });
});

test("EC-NST-30 history proxy: the parent's undo restores the previous card snapshot", async ({
  page,
}) => {
  await page.goto("/?nested&proxy");
  await card(page).scrollIntoViewIfNeeded();
  await expect(editable(card(page))).toBeVisible();
  const stored = (): Promise<string> =>
    page.evaluate(() => {
      let doc = "";
      window.__muharrir?.["doc"]?.tiptap.state.doc.descendants((n) => {
        if (n.type.name === "noteCard") doc = JSON.stringify(n.attrs["doc"]);
      });
      return doc;
    });
  await editable(card(page)).click();
  await page.keyboard.press("End");
  await page.keyboard.type(" first");
  await expect.poll(stored).toContain("first");
  // Leave the card (Esc selects it in the parent and flushes the snapshot), then undo in the parent.
  await page.keyboard.press("Escape");
  await expect(card(page)).toHaveAttribute("data-selected", "");
  // With another island right after the card the focus must stay in the page (it used to move into that island).
  await expect(
    page
      .locator(".pg-doc [contenteditable=true]:not(.muharrir-island *)")
      .filter({ has: page.locator(".muharrir-island[data-nested=noteCard]") }),
  ).toBeFocused();
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(stored).not.toContain("first");
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect.poll(stored).toContain("first");
});

test("EC-NST-38 a reference block without a document offers a picker: search, pick with the keyboard, create, change", async ({
  page,
}) => {
  await page.goto("/?nested&pick");
  const blocks = page.locator(".pg-doc .muharrir-island[data-nested=syncedBlock]");
  const empty = blocks.last();
  await empty.scrollIntoViewIfNeeded();
  const search = empty.getByRole("combobox", { name: "Search documents" });
  await expect(search).toBeVisible();
  await settled(page);
  await page.screenshot({ path: ".screenshots/nested-blocks/reference-picker-light-en.png" });
  const axe = await new AxeBuilder({ page }).disableRules(["region"]).analyze();
  expect(axe.violations.map((v) => v.id)).toEqual([]);
  // The listbox shows the stored documents; typing filters them.
  const options = empty.getByRole("option");
  await expect(options).toHaveCount(3);
  await search.fill("snip");
  await expect(options).toHaveCount(2); // "Shared snippet" + "Create “snip”"
  await expect(options.first()).toContainText("Shared snippet");
  await page.keyboard.press("Enter");
  // The child editor now shows the chosen document and the block remembers the id and title.
  await expect(empty.locator("[contenteditable=true]").first()).toContainText(
    "Shared snippet: edited once",
  );
  await expect
    .poll(() =>
      page.evaluate(() => {
        const found: string[] = [];
        window.__muharrir?.["doc"]?.tiptap.state.doc.descendants((n) => {
          if (n.type.name === "syncedBlock") found.push(String(n.attrs["docId"]));
        });
        return found.at(-1);
      }),
    )
    .toBe("plain");
  // Change: the corner button reopens the picker; Esc keeps the document.
  await empty.getByRole("button", { name: "Change document" }).click();
  await expect(empty.getByRole("combobox", { name: "Search documents" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(empty.locator("[contenteditable=true]").first()).toContainText("Shared snippet");
  // Create: a title that does not exist becomes a new, empty document stored under a fresh id.
  await empty.getByRole("button", { name: "Change document" }).click();
  await empty.getByRole("combobox", { name: "Search documents" }).fill("Meeting notes");
  await empty.getByRole("option", { name: "Create “Meeting notes”" }).click();
  await expect
    .poll(() => page.evaluate(() => [...(window.__nestedDocs?.values() ?? [])].map((d) => d.title)))
    .toContain("Meeting notes");
});

for (const theme of ["light", "dark"] as const) {
  for (const lang of ["en", "ar"] as const) {
    test(`EC-NST-38 reference picker ${theme}/${lang} (screenshot, axe)`, async ({ page }) => {
      await page.setViewportSize({ width: 1000, height: 1000 });
      await page.goto("/?nested&pick");
      await page.getByLabel("Theme").selectOption(theme);
      await page.getByLabel("Language").selectOption(lang);
      const empty = page.locator(".pg-doc .muharrir-island[data-nested=syncedBlock]").last();
      await empty.scrollIntoViewIfNeeded();
      const search = empty.getByRole("combobox");
      await expect(search).toBeVisible();
      await expect(empty.getByRole("option").first()).toBeVisible();
      await settled(page);
      await empty.evaluate((el) => el.scrollIntoView({ block: "center" }));
      await settled(page);
      const box = await empty.boundingBox();
      expect(box).not.toBeNull();
      if (box)
        await page.screenshot({
          path: `.screenshots/nested-blocks/reference-picker-${theme}-${lang}.png`,
          clip: box,
        });
      const axe = await new AxeBuilder({ page }).disableRules(["region"]).analyze();
      expect(axe.violations.map((v) => v.id)).toEqual([]);
    });
  }
}

test("EC-NST-22 find and replace reach the documents inside note cards (count, navigation, replace all, one undo)", async ({
  page,
}) => {
  const surface = page
    .locator(".pg-doc [contenteditable=true]:not(.muharrir-island *)")
    .filter({ has: page.locator(".muharrir-island[data-nested=noteCard]") });
  const cardText = (): Promise<string> =>
    page.evaluate(() => {
      let doc = "";
      window.__muharrir?.["doc"]?.tiptap.state.doc.descendants((n) => {
        if (n.type.name === "noteCard") doc = JSON.stringify(n.attrs["doc"]);
      });
      return doc;
    });
  await surface.click({ position: { x: 20, y: 20 } });
  await page.keyboard.press("ControlOrMeta+f");
  const find = page.getByRole("search");
  await find.getByRole("searchbox").fill("with its own editor");
  await expect(find.getByText("1 more match in an embedded block")).toBeVisible();
  await settled(page);
  await page.screenshot({ path: ".screenshots/nested-blocks/find-islands-light-en.png" });
  // Navigation mounts the card's editor, selects the hit inside it and focuses it.
  await find.getByRole("button", { name: "Next match in embedded blocks" }).click();
  await expect
    .poll(() => page.evaluate(() => window.getSelection()?.toString() ?? ""))
    .toBe("with its own editor");
  await expect(editable(card(page))).toBeFocused();
  // Replace all reaches into the card (one transaction on the page).
  await find.locator('[data-find="replace"]').fill("with a private editor");
  await find.getByRole("button", { name: "Replace all" }).click();
  await expect.poll(cardText).toContain("with a private editor");
  await expect.poll(cardText).not.toContain("with its own editor");
  await page.evaluate(() => window.__muharrir?.["doc"]?.commands.undo());
  await expect.poll(cardText).toContain("with its own editor");
});

for (const theme of ["light", "dark"] as const) {
  for (const lang of ["en", "ar"] as const) {
    test(`EC-NST-22 find bar with hits in embedded blocks ${theme}/${lang} (screenshot, axe)`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1000, height: 900 });
      await page.goto("/?nested&pick");
      await page.getByLabel("Theme").selectOption(theme);
      await page.getByLabel("Language").selectOption(lang);
      const surface = page
        .locator(".pg-doc [contenteditable=true]:not(.muharrir-island *)")
        .filter({ has: page.locator(".muharrir-island[data-nested=noteCard]") });
      await surface.click({ position: { x: 20, y: 20 } });
      await expect(surface).toBeFocused();
      const find = page.getByRole("search");
      // The editor is rebuilt after a theme/language change: retry the chord until the bar opens.
      await expect(async () => {
        await page.keyboard.press("ControlOrMeta+f");
        await expect(find.getByRole("searchbox")).toBeVisible({ timeout: 4000 });
      }).toPass({ timeout: 20_000 });
      await find.getByRole("searchbox").fill(lang === "ar" ? "بمحرر" : "own editor");
      await expect(find.locator(".muharrir-find-islands")).toBeVisible();
      await settled(page);
      const box = await find.boundingBox();
      expect(box).not.toBeNull();
      if (box)
        await page.screenshot({
          path: `.screenshots/nested-blocks/find-islands-${theme}-${lang}.png`,
          clip: {
            x: Math.max(0, box.x - 8),
            y: Math.max(0, box.y - 8),
            width: box.width + 16,
            height: box.height + 16,
          },
        });
      const axe = await new AxeBuilder({ page }).disableRules(["region"]).analyze();
      expect(axe.violations.map((v) => v.id)).toEqual([]);
    });
  }
}
