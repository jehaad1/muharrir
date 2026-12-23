import { mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { caretAtEnd, docSurface, settled } from "./helpers.ts";

const menu = (page: Page) => page.locator(".muharrir-url-menu");

async function pasteUrl(page: Page, url: string): Promise<void> {
  await page.evaluate((u) => {
    const surface = document.querySelector<HTMLElement>(".pg-doc [contenteditable=true]");
    if (!surface) throw new Error("no surface");
    const dt = new DataTransfer();
    dt.setData("text/plain", u);
    surface.dispatchEvent(
      new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: dt }),
    );
  }, url);
  // The menu fades in: wait for the entry animation so clicks do not race it under load.
  await expect(page.locator(".muharrir-url-menu")).toBeVisible();
  await settled(page);
}

async function newLine(page: Page): Promise<void> {
  // The English article ends with "The end."; the Arabic sample ends with the mixed-script line.
  const last = docSurface(page)
    .getByText(/The end\.|Mixed/)
    .last();
  await caretAtEnd(last);
  await page.keyboard.press("Enter");
  await expect
    .poll(() =>
      page.evaluate(
        () => window.__muharrir?.["doc"]?.tiptap.state.selection.$from.parent.textContent,
      ),
    )
    .toBe("");
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 1000 });
  // Exercise our real iframe element/sandbox with deterministic content; third-party scripts can steal focus.
  await page.route("https://www.youtube.com/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><title>Embed fixture</title>",
    }),
  );
  await page.goto("/?embed");
  await expect(docSurface(page)).toBeVisible();
  await newLine(page);
});

test("EC-EMB-11 URL actions survive the paste notification; a later document edit dismisses them", async ({
  page,
}) => {
  await pasteUrl(page, "https://example.com/article");
  // Force the real deferred event instead of waiting an arbitrary number of milliseconds.
  await page.evaluate(() => window.__muharrir?.["doc"]?.flush());
  await expect(menu(page)).toBeVisible();
  await page.evaluate(() => {
    const editor = window.__muharrir?.["doc"];
    editor?.commands.insertText(" edited");
    editor?.flush();
  });
  await expect(menu(page)).toHaveCount(0);
});

test("EC-EMB-11 pasting a URL offers Keep / Bookmark / Embed; Embed makes a sandboxed iframe in one step; undo restores the link", async ({
  page,
}) => {
  await pasteUrl(page, "https://youtu.be/dQw4w9WgXcQ");
  await expect(menu(page)).toBeVisible();
  await expect(menu(page).getByRole("menuitem", { name: "Keep as link" })).toBeVisible();
  await menu(page).getByRole("menuitem", { name: "Embed" }).click();
  const frame = docSurface(page).locator("figure.muharrir-embed iframe");
  await expect(frame).toHaveAttribute("src", "https://www.youtube.com/embed/dQw4w9WgXcQ");
  await expect(frame).toHaveAttribute("sandbox", /allow-scripts/);
  await expect(frame).toHaveAttribute("title", "YouTube video");
  await docSurface(page).press("ControlOrMeta+z");
  await expect(docSurface(page).locator("figure.muharrir-embed")).toHaveCount(0);
  await expect(docSurface(page).locator('a[href="https://youtu.be/dQw4w9WgXcQ"]')).toHaveCount(1);
});

test("EC-EMB-11 Esc keeps the plain link; typing dismisses the menu", async ({ page }) => {
  await pasteUrl(page, "https://example.com/article");
  await expect(menu(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu(page)).toHaveCount(0);
  await expect(docSurface(page).locator('a[href="https://example.com/article"]')).toHaveCount(1);
});

test("EC-EMB-03 a URL that cannot be framed only offers Bookmark", async ({ page }) => {
  await pasteUrl(page, "https://evil.example/page");
  await expect(menu(page).getByRole("menuitem", { name: "Bookmark" })).toBeVisible();
  await expect(menu(page).getByRole("menuitem", { name: "Embed" })).toHaveCount(0);
});

test("EC-EMB-08 Bookmark becomes a card and is filled from the resolver", async ({ page }) => {
  await pasteUrl(page, "https://example.com/article");
  await menu(page).getByRole("menuitem", { name: "Bookmark" }).click();
  const card = docSurface(page).locator(".muharrir-bookmark-block a.muharrir-bookmark");
  await expect(card).toHaveAttribute("href", "https://example.com/article");
  await expect(card.locator(".muharrir-bookmark__title")).toHaveText("Demo page on example.com", {
    timeout: 5000,
  });
});

test("the slash menu asks for a URL and inserts the block", async ({ page }) => {
  await page.keyboard.type("/bookmark");
  await page
    .getByRole("listbox", { name: "Insert a block" })
    .getByRole("option", { name: "Bookmark", exact: true })
    .click();
  await page.getByLabel("Paste a link").fill("https://example.org/post");
  await page.keyboard.press("Enter");
  await expect(docSurface(page).locator(".muharrir-bookmark-block")).toHaveCount(1);
  await page.keyboard.type("/embed");
  await page
    .getByRole("listbox", { name: "Insert a block" })
    .getByRole("option", { name: "Embed", exact: true })
    .click();
  await page.getByLabel("Paste a link").fill("https://evil.example/x");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert")).toContainText("can’t be embedded");
});

for (const theme of ["light", "dark"] as const) {
  for (const lang of ["en", "ar"] as const) {
    test(`EC-EMB-07 embeds and bookmarks are accessible ${theme}/${lang}`, async ({ page }) => {
      await page.getByLabel("Theme").selectOption(theme);
      await page.getByLabel("Language").selectOption(lang);
      await newLine(page);
      await pasteUrl(page, "https://youtu.be/dQw4w9WgXcQ");
      await menu(page)
        .getByRole("menuitem", { name: lang === "ar" ? "تضمين" : "Embed" })
        .click();
      await newLine(page);
      await pasteUrl(page, "https://example.com/article");
      await menu(page)
        .getByRole("menuitem", { name: lang === "ar" ? "إشارة مرجعية" : "Bookmark" })
        .click();
      // The resolver is a demo adapter behind a timer; the full suite runs this under heavy parallel load.
      await expect(docSurface(page).locator(".muharrir-bookmark__title")).toHaveText(/Demo page/, {
        timeout: 15_000,
      });
      await settled(page);
      const results = await new AxeBuilder({ page })
        .include(".pg-doc")
        .disableRules(["frame-tested"])
        .analyze();
      // The framed third-party page (here the browser's offline error page) is not ours to fix.
      const ours = results.violations.filter(
        (v) => !v.nodes.every((n) => n.target.some((t) => String(t) === "iframe")),
      );
      expect(ours).toEqual([]);
      mkdirSync(".screenshots/embeds", { recursive: true });
      await page.screenshot({
        path: `.screenshots/embeds/embed-${theme}-${lang}.png`,
        fullPage: true,
      });
    });
  }
}
