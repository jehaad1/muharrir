import { expect, type Locator, type Page, test } from "@playwright/test";
import { docSurface, settled } from "./helpers.ts";

async function openDocument(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1100, height: 760 });
  await page.goto("/?diagnostics");
  await page.getByLabel("Preset").selectOption("document");
  await expect(docSurface(page)).toBeVisible();
}

/** Select the first word of the document's first heading (any language; "forward" is leftwards in RTL). */
async function selectFirstWord(page: Page): Promise<void> {
  await docSurface(page)
    .locator("h1")
    .first()
    .evaluate((el) => {
      const node = el.firstChild;
      if (!node || node.nodeType !== Node.TEXT_NODE) throw new Error("missing heading text");
      const surface = el.closest("[contenteditable=true]");
      if (surface instanceof HTMLElement) surface.focus();
      const text = node.textContent ?? "";
      const end = text.search(/\s/);
      const range = document.createRange();
      range.setStart(node, 0);
      range.setEnd(node, end < 0 ? text.length : end);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    });
  await expect
    .poll(() => page.evaluate(() => window.__muharrir?.["doc"]?.selection.get().text ?? ""))
    .not.toBe("");
}

test("M-07 M-09 M-10 color, size and family from the toolbar apply to the selection and undo", async ({
  page,
}) => {
  await openDocument(page);
  await selectFirstWord(page);
  await page.getByRole("button", { name: "Text color" }).click();
  const menu = page.getByRole("menu", { name: "Text color" });
  await expect(menu).toBeVisible();
  await settled(page);
  await page.screenshot({ path: ".screenshots/text-style/text-color-light-en.png" });
  await menu.getByRole("menuitemradio", { name: "Red", exact: true }).click();
  await expect(docSurface(page).locator('span[data-color="red"]')).toContainText("Muharrir");
  await expect(docSurface(page)).toBeFocused();
  await page.getByRole("button", { name: "Font size" }).click();
  await page.getByRole("menuitemradio", { name: "Huge" }).click();
  await expect(docSurface(page).locator('span[data-size="2xl"]')).toContainText("Muharrir");
  await page.getByRole("button", { name: "Font family" }).click();
  await settled(page);
  await page.screenshot({ path: ".screenshots/text-style/font-family-light-en.png" });
  await page.getByRole("menuitemradio", { name: "Serif", exact: true }).click();
  await expect(docSurface(page).locator('span[data-font="serif"]')).toContainText("Muharrir");
  // The toolbar reflects the selection: color bar, family label.
  await expect(page.getByRole("button", { name: "Font family" })).toContainText("Serif");
  // One undo step per choice.
  await page.keyboard.press("ControlOrMeta+z");
  await expect(docSurface(page).locator('span[data-font="serif"]')).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(docSurface(page).locator('span[data-size="2xl"]')).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(docSurface(page).locator('span[data-color="red"]')).toHaveCount(0);
});

for (const theme of ["light", "dark"] as const) {
  for (const lang of ["en", "ar"] as const) {
    test(`M-07 toolbar and color menu ${theme}/${lang} (screenshot)`, async ({ page }) => {
      await openDocument(page);
      await page.getByLabel("Theme").selectOption(theme);
      await page.getByLabel("Language").selectOption(lang);
      await selectFirstWord(page);
      const color = page.getByRole("button", { name: /Text color|لون النص/ });
      await color.click();
      await settled(page);
      await page.screenshot({
        path: `.screenshots/text-style/text-style-${theme}-${lang}.png`,
        clip: { x: 0, y: 60, width: 1100, height: 420 },
      });
    });
  }
}

test("EC-MRK-12 Mod-Shift-. and Mod-Shift-, step the font size of the selection", async ({
  page,
}) => {
  await openDocument(page);
  await selectFirstWord(page);
  await page.keyboard.press("ControlOrMeta+Shift+.");
  await expect(docSurface(page).locator('span[data-size="lg"]')).toContainText("Muharrir");
  await page.keyboard.press("ControlOrMeta+Shift+.");
  await expect(docSurface(page).locator('span[data-size="xl"]')).toContainText("Muharrir");
  await page.keyboard.press("ControlOrMeta+Shift+,");
  await page.keyboard.press("ControlOrMeta+Shift+,");
  await expect(docSurface(page).locator("span[data-size]")).toHaveCount(0);
});

test("M-09 a custom pixel size from the font size menu (validated), one undo step", async ({
  page,
}) => {
  await openDocument(page);
  await selectFirstWord(page);
  await page.getByRole("button", { name: "Font size" }).click();
  await page.getByRole("menuitemradio", { name: "Custom size…" }).click();
  const field = page.getByRole("textbox", { name: "Size in pixels" });
  await expect(field).toBeFocused();
  await field.fill("500");
  await field.press("Enter");
  await expect(page.getByRole("alert")).toContainText("Enter a size in pixels");
  await field.fill("22");
  await settled(page);
  await page.screenshot({ path: ".screenshots/text-style/font-size-custom-light-en.png" });
  await field.press("Enter");
  await expect(docSurface(page).locator('span[data-size="22px"]')).toContainText("Muharrir");
  await expect(docSurface(page)).toBeFocused();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(docSurface(page).locator("span[data-size]")).toHaveCount(0);
});

test("EC-MRK-05 custom colors are remembered as recent colors", async ({ page }) => {
  await openDocument(page);
  await page.evaluate(() => window.localStorage.removeItem("muharrir:recent-colors"));
  await selectFirstWord(page);
  // The native picker commits through a `change` event; drive it the way the browser does.
  await page.evaluate(() => {
    const input = document.querySelector<HTMLInputElement>('input[type="color"]');
    if (!input) throw new Error("no color input");
    input.value = "#12ab34";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await expect(docSurface(page).locator('span[data-color="#12ab34"]')).toContainText("Muharrir");
  await page.getByRole("button", { name: "Text color" }).click();
  await expect(page.getByRole("menu", { name: "Text color" })).toBeVisible();
  const recent = page.getByRole("group", { name: "Recent colors" });
  await expect(recent).toBeVisible();
  await settled(page);
  await page.screenshot({ path: ".screenshots/text-style/text-color-recent-light-en.png" });
  await recent.getByRole("menuitemradio", { name: "#12ab34" }).click();
  await expect(docSurface(page).locator('span[data-color="#12ab34"]')).toHaveCount(1);
  expect(await page.evaluate(() => window.localStorage.getItem("muharrir:recent-colors"))).toBe(
    '["#12ab34"]',
  );
});

test("EC-MRK-11 a host font: listed in the menu, mapped to its stack with a fallback while it loads, FontFace registered", async ({
  page,
}) => {
  await page.route("**/fonts/brand.woff2", (route) => route.fulfill({ status: 404, body: "" }));
  await page.setViewportSize({ width: 1100, height: 760 });
  await page.goto("/?fonts");
  await page.getByLabel("Preset").selectOption("document");
  await expect(docSurface(page)).toBeVisible();
  await selectFirstWord(page);
  await page.getByRole("button", { name: "Font family" }).click();
  await page.getByRole("menuitemradio", { name: "Brand", exact: true }).click();
  const span = docSurface(page).locator('span[data-font="brand"]');
  await expect(span).toContainText("Muharrir");
  const family = await span.evaluate((el) => getComputedStyle(el).fontFamily);
  expect(family).toContain("Muharrir Brand");
  expect(family).toContain("Georgia"); // the fallback keeps the text visible (and laid out) while the file loads or fails
  const faces = await page.evaluate(() =>
    [...document.fonts].map((f) => f.family.replaceAll('"', "")),
  );
  expect(faces).toContain("Muharrir Brand");
});

test("EC-MRK-04 Ctrl+\\ clears the formatting of the selection in one undo step", async ({
  page,
}) => {
  await openDocument(page);
  await selectFirstWord(page);
  await page.keyboard.press("ControlOrMeta+b");
  await page.getByRole("button", { name: "Text color" }).click();
  await page
    .getByRole("menu", { name: "Text color" })
    .getByRole("menuitemradio", { name: "Red", exact: true })
    .click();
  await expect(docSurface(page).locator('span[data-color="red"]')).toContainText("Muharrir");
  await page.keyboard.press("ControlOrMeta+Backslash");
  await expect(docSurface(page).locator('span[data-color="red"]')).toHaveCount(0);
  await expect(docSurface(page).locator("h1 strong")).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(docSurface(page).locator('span[data-color="red"]')).toContainText("Muharrir");
});

test("EC-MRK-10 italic in a right-to-left block has no synthetic slant (dotted emphasis instead)", async ({
  page,
}) => {
  await openDocument(page);
  await page.getByLabel("Language").selectOption("ar");
  // The editor is rebuilt with the Arabic document: wait for it before selecting anything.
  await expect(docSurface(page).locator("h1").first()).toContainText("مرحباً");
  await selectFirstWord(page);
  await page.keyboard.press("ControlOrMeta+i");
  const em = docSurface(page).locator("em").first();
  await expect(em).toBeVisible();
  const style = await em.evaluate((el) => {
    const cs = getComputedStyle(el);
    return { fontStyle: cs.fontStyle, line: cs.textDecorationLine, kind: cs.textDecorationStyle };
  });
  expect(style).toEqual({ fontStyle: "normal", line: "underline", kind: "dotted" });
});

for (const theme of ["light", "dark"] as const) {
  test(`EC-MRK-05 EC-TLB-04 a custom color that is hard to read on the ${theme} background is flagged in the menu`, async ({
    page,
  }) => {
    await openDocument(page);
    await page.getByLabel("Theme").selectOption(theme);
    // Near-background colors: nearly white on the light page, nearly black on the dark one; plus one that reads fine.
    const bad = theme === "light" ? "#f5f5f5" : "#111111";
    const good = theme === "light" ? "#111111" : "#f5f5f5";
    await page.evaluate(
      ([a, b]) => window.localStorage.setItem("muharrir:recent-colors", JSON.stringify([a, b])),
      [bad, good],
    );
    await openDocument(page);
    await page.getByLabel("Theme").selectOption(theme);
    await selectFirstWord(page);
    await page.getByRole("button", { name: "Text color" }).click();
    const recent = page.getByRole("group", { name: "Recent colors" });
    await expect(recent).toBeVisible();
    const flagged = recent.getByRole("menuitemradio", { name: new RegExp(`${bad}.*low contrast`) });
    await expect(flagged).toHaveAttribute("data-warn", "");
    const good1 = recent.getByRole("menuitemradio", { name: good, exact: true });
    await expect(good1).not.toHaveAttribute("data-warn", "");
    // EC-TLB-04: the marker is a small disc on the corner, not an orange dashed ring, and the label says why.
    const mark = (
      el: Locator,
      pseudo: "::after" | null,
    ): Promise<{ outline: string; content: string; width: string }> =>
      el.evaluate((node, p) => {
        const s = getComputedStyle(node, p);
        return { outline: s.outlineStyle, content: s.content, width: s.width };
      }, pseudo);
    expect(await mark(flagged, null)).toMatchObject({ outline: "none" });
    expect(await mark(flagged, "::after")).toMatchObject({ content: '""', width: "8px" });
    expect((await mark(good1, "::after")).content).toBe("none");
    await expect(flagged).toHaveAccessibleName(/low contrast/);
    await settled(page);
    await page.screenshot({ path: `.screenshots/text-style/text-color-contrast-${theme}-en.png` });
  });
}

for (const [theme, lang] of [
  ["light", "en"],
  ["dark", "ar"],
] as const) {
  test(`EC-MRK-04 the toolbar's clear-formatting button strips the marks of the selection in one undo step (${theme}, ${lang})`, async ({
    page,
  }) => {
    await openDocument(page);
    await page.getByLabel("Theme").selectOption(theme);
    await page.getByLabel("Language").selectOption(lang);
    await selectFirstWord(page);
    const clear = page.getByRole("toolbar").getByRole("button", {
      name: lang === "en" ? /^Clear formatting/ : /^مسح التنسيق/,
    });
    // Plain words: nothing to clear, so the button is unavailable (aria-disabled keeps it in the tab order).
    await expect(clear).toHaveAttribute("aria-disabled", "true");
    await page.evaluate(() => {
      const e = window.__muharrir?.["doc"];
      e?.commands.toggleBold();
      e?.commands.toggleItalic();
      e?.commands.setTextColor({ color: "red" });
    });
    await expect(clear).not.toHaveAttribute("aria-disabled", "true");
    await settled(page);
    await page.screenshot({
      path: `.screenshots/text-style/clear-formatting-${theme}-${lang}.png`,
      clip: await clear.evaluate((el) => {
        const bar = el.closest("[role=toolbar]")?.getBoundingClientRect();
        return bar
          ? { x: bar.x, y: bar.y, width: bar.width, height: bar.height }
          : { x: 0, y: 0, width: 600, height: 60 };
      }),
    });
    await clear.click();
    await expect(clear).toHaveAttribute("aria-disabled", "true");
    await expect(docSurface(page).locator("h1 strong, h1 em")).toHaveCount(0);
    await expect(docSurface(page)).toBeFocused();
    await page.keyboard.press("ControlOrMeta+z");
    await expect(docSurface(page).locator("h1 strong")).toHaveCount(1);
  });
}

for (const theme of ["light", "dark"] as const) {
  test(`EC-MRK-05 a custom highlight that makes the text hard to read in ${theme} is flagged in the menu, and a good one is applied`, async ({
    page,
  }) => {
    await openDocument(page);
    await page.getByLabel("Theme").selectOption(theme);
    // Near the text color: nearly black on the light page, nearly white on the dark one; plus one that reads fine.
    const bad = theme === "light" ? "#202020" : "#f0f0f0";
    const good = theme === "light" ? "#ffe066" : "#4a4a2a";
    await page.evaluate(
      ([a, b]) => window.localStorage.setItem("muharrir:recent-highlights", JSON.stringify([a, b])),
      [bad, good],
    );
    await openDocument(page);
    await page.getByLabel("Theme").selectOption(theme);
    await selectFirstWord(page);
    await page.getByRole("button", { name: "Highlight color" }).click();
    const recent = page.getByRole("group", { name: "Recent colors" });
    await expect(recent).toBeVisible();
    const flagged = recent.getByRole("menuitemradio", {
      name: new RegExp(`${bad}.*low contrast with the text`),
    });
    await expect(flagged).toHaveAttribute("data-warn", "");
    await expect(
      recent.getByRole("menuitemradio", { name: good, exact: true }),
    ).not.toHaveAttribute("data-warn", "");
    await settled(page);
    await page.screenshot({ path: `.screenshots/text-style/highlight-contrast-${theme}-en.png` });
    await recent.getByRole("menuitemradio", { name: good, exact: true }).click();
    const mark = docSurface(page).locator("h1 mark").first();
    await expect(mark).toContainText("Muharrir");
    await expect(mark).toHaveAttribute("data-color", good);
    const rgb = await mark.evaluate((el) => getComputedStyle(el).backgroundColor);
    const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(good.slice(i, i + 2), 16));
    expect(rgb).toBe(`rgb(${r}, ${g}, ${b})`);
  });
}

test("EC-MRK-05 a token highlight from the menu is applied, shown as chosen, and 'Default' removes it", async ({
  page,
}) => {
  await openDocument(page);
  await selectFirstWord(page);
  await page.getByRole("button", { name: "Highlight color" }).click();
  await page
    .getByRole("menu", { name: "Highlight color" })
    .getByRole("menuitemradio", { name: "Green", exact: true })
    .click();
  await expect(docSurface(page).locator('h1 mark[data-color="green"]')).toContainText("Muharrir");
  await page.getByRole("button", { name: "Highlight color" }).click();
  await expect(
    page.getByRole("menu", { name: "Highlight color" }).getByRole("menuitemradio", {
      name: "Green",
      exact: true,
    }),
  ).toHaveAttribute("aria-checked", "true");
  await page
    .getByRole("menu", { name: "Highlight color" })
    .getByRole("menuitemradio", { name: "Default", exact: true })
    .click();
  await expect(docSurface(page).locator("h1 mark")).toHaveCount(0);
});
