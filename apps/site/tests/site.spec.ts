import { readFileSync } from "node:fs";
import { join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { GALLERY } from "../src/lib/gallery.ts";

const paths = JSON.parse(
  readFileSync(join(import.meta.dirname, "../src/generated/paths.json"), "utf8"),
) as string[];
const pages = paths.filter((p) => p !== "/404/" && p !== "/docs/");
const demos = GALLERY.flatMap((g) => g.demos.map((d) => d.name));

/** Errors the page reports while a test runs. */
function errorsOf(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  return errors;
}

const choose = (page: Page, lang: string, theme: string): Promise<void> =>
  page.addInitScript(
    ([l, t]) => {
      localStorage.setItem("lang", l ?? "en");
      localStorage.setItem("theme", t ?? "light");
    },
    [lang, theme],
  );

test.describe("every page", () => {
  for (const lang of ["en", "ar"]) {
    test(`opens without errors and fits a phone (${lang})`, async ({ page }) => {
      test.setTimeout(120_000);
      await choose(page, lang, "light");
      await page.setViewportSize({ width: 320, height: 640 });
      const errors = errorsOf(page);
      for (const path of pages) {
        const answer = await page.goto(path);
        expect(answer?.status(), path).toBe(200);
        await expect(page.locator("h1:visible").first(), path).toBeVisible();
        const wide = await page.evaluate(() => {
          const width = document.documentElement.clientWidth;
          const scrolls = (e: Element | null): boolean =>
            e !== null &&
            (/auto|scroll|hidden/.test(getComputedStyle(e).overflowX) || scrolls(e.parentElement));
          return [...document.querySelectorAll("main *, header *, footer *")]
            .filter((e) => {
              const r = e.getBoundingClientRect();
              return (
                r.width > 0 && (r.right > width + 1 || r.left < -1) && !scrolls(e.parentElement)
              );
            })
            .map((e) => e.outerHTML.slice(0, 120));
        });
        expect(wide, path).toEqual([]);
      }
      expect(errors).toEqual([]);
    });
  }
});

test("every link inside the site leads somewhere", async ({ request }) => {
  const seen = new Set<string>();
  for (const path of pages) {
    const html = await (await request.get(path)).text();
    for (const [, href] of html.matchAll(/ (?:href|src)="(\/[^"#?]*)/g)) if (href) seen.add(href);
  }
  expect(seen.size).toBeGreaterThan(pages.length);
  for (const href of seen) expect((await request.get(href)).status(), href).toBe(200);
});

for (const [lang, theme] of [
  ["en", "light"],
  ["ar", "dark"],
] as const) {
  for (const path of ["/", "/docs/start/", "/demos/", "/compare/", "/brand/", "/privacy/"]) {
    test(`${path} has no accessibility violations (${lang}, ${theme})`, async ({ page }) => {
      await choose(page, lang, theme);
      await page.goto(path);
      await page.waitForTimeout(800);
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(
        violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`),
      ).toEqual([]);
    });
  }
}

test("every demo runs, shows its source and starts over", async ({ page }) => {
  test.setTimeout(90_000);
  const errors = errorsOf(page);
  await page.goto("/demos/");
  for (const name of demos) {
    await page.locator(`.gallery nav a[href="#${name}"]`).click();
    await expect(page.locator(".demo-host"), name).toHaveAttribute("data-state", "ready");
    await expect(page.locator(".demo-host .muharrir-prose").first(), name).toBeVisible();
    const code = page.locator(".demo-actions button").first();
    await code.click();
    await expect(page.locator(".demo-code pre"), name).toBeVisible();
    await code.click();
    await page.getByRole("button", { name: "Start this example over" }).click();
    await expect(page.locator(".demo-host .muharrir-prose").first(), name).toBeVisible();
  }
  expect(errors).toEqual([]);
});

test("the language changes in place and is remembered", async ({ page }) => {
  await page.goto("/docs/start/");
  await page.evaluate(() => scrollTo({ top: 300, behavior: "instant" }));
  await page.getByRole("button", { name: "العربية" }).click();
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  expect(new URL(page.url()).pathname).toBe("/docs/start/");
  expect(await page.evaluate(() => scrollY)).toBeGreaterThan(100);
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("lang", "ar");
  await page.getByRole("button", { name: "English" }).click();
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
});

test("search opens from the keyboard and goes to the section", async ({ page }) => {
  await page.goto("/docs/start/");
  await page.keyboard.press("ControlOrMeta+k");
  await page.keyboard.type("uploads");
  await expect(page.getByRole("option").first()).toContainText(/upload/i);
  const href = await page.getByRole("option").first().getByRole("link").getAttribute("href");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL((url) => `${url.pathname}${url.hash}` === href);
});

test("typing in the first editor works", async ({ page }) => {
  await page.goto("/");
  const editor = page.locator(".stage [contenteditable=true]").first();
  await editor.getByText("Pack a camera", { exact: true }).click();
  await page.keyboard.press("End");
  await page.keyboard.type(" and a hat");
  await expect(editor).toContainText("Pack a camera and a hat");
});

test("two writers see each other's text", async ({ page }) => {
  await page.goto("/demos/#collab");
  const [first, second] = [0, 1].map((i) =>
    page.locator(".demo-pair [contenteditable=true]").nth(i),
  );
  await first?.locator("p").first().click();
  await page.keyboard.press("End");
  await page.keyboard.type(" Hello.");
  await expect(second ?? page.locator("none")).toContainText("Hello.");
});

test("an address with no page says so", async ({ page }) => {
  const answer = await page.goto("/docs/nothing/");
  expect(answer?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "There is no page here" })).toBeVisible();
  await page.getByRole("main").getByRole("button", { name: "Search the docs" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
});

test("on a phone the list of pages opens and closes, in both directions", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  for (const lang of ["en", "ar"]) {
    await page.goto("/docs/start/");
    await page.evaluate((l) => localStorage.setItem("lang", l), lang);
    await page.reload();
    const link = page.locator(".side a").first();
    await expect(link).not.toBeInViewport();
    await page.locator(".top button").first().click();
    await expect(link).toBeInViewport({ ratio: 1 });
    await page.keyboard.press("Escape");
    await expect(link).not.toBeInViewport();
  }
  await context.close();
});
