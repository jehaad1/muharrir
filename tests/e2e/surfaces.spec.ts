import { expect, type Page, test } from "@playwright/test";
import { docSurface, settled } from "./helpers.ts";

/** The floating surfaces on a wide screen: what they say, where they stand and what they leave in sight. */

const PICTURE =
  '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="teal"/></svg>';

async function open(page: Page, lang: "en" | "ar" = "en", path = "/"): Promise<void> {
  await page.setViewportSize({ width: 1200, height: 900 });
  await page.route("https://pictures.example/**", (route) =>
    route.fulfill({ contentType: "image/svg+xml", body: PICTURE }),
  );
  await page.goto(path);
  await page.getByLabel("Language").selectOption(lang);
  await expect(docSurface(page)).toBeVisible();
}

/** An empty line at the end, with the caret in it. */
async function lastLine(page: Page): Promise<void> {
  await docSurface(page).getByText("The end.").click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
}

test("EC-OVL-04 the @ menu names its groups and its days, and a name in the other script stands with the rest", async ({
  page,
}) => {
  await open(page);
  await lastLine(page);
  await page.keyboard.type("@");
  const menu = page.locator(".muharrir-slash[data-ready]");
  await expect(menu.getByRole("option", { name: /ليلى/ })).toBeVisible();
  await expect(menu.locator(".muharrir-menu-heading")).toHaveText(["Dates", "People", "Pages"]);
  await expect(menu.getByRole("option").first()).toHaveText(/^Today/);
  await expect(menu).not.toContainText(/[\u{1F300}-\u{1FAFF}]|\buser\b|\bpage\b/u);
  // Where the letters begin, not the box: an Arabic name in an English menu starts at the same edge as the others.
  const starts = await menu.locator("[role=option] .muharrir-menu-label").evaluateAll((els) =>
    els.map((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return Math.round(range.getBoundingClientRect().left);
    }),
  );
  expect(new Set(starts).size).toBe(1);
});

test("EC-PAL-05 the palette's backdrop darkens the page in the dark theme too", async ({
  page,
}) => {
  await open(page);
  await page.getByLabel("Theme").selectOption("dark");
  await docSurface(page).locator("p").first().click();
  await page.keyboard.press("ControlOrMeta+Alt+k");
  const backdrop = page.locator(".muharrir-modal-backdrop");
  await expect(backdrop).toBeVisible();
  await settled(page);
  const color = await backdrop.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(color).toMatch(/^rgba\(0, 0, 0/);
  // One surface: the field is not a band of its own.
  const field = page.locator(".muharrir-palette-input");
  expect(await field.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(
    "rgba(0, 0, 0, 0)",
  );
});

for (const lang of ["en", "ar"] as const) {
  test(`EC-MED-22 a selected picture asks for a caption, and its resize handle is on the picture ${lang}`, async ({
    page,
  }) => {
    await open(page, lang);
    await page.evaluate(() => {
      const e = window.__muharrir?.["doc"];
      const first = e?.blocks.list()[1];
      if (first)
        e?.blocks.insert(
          { type: "image", attrs: { src: "https://pictures.example/a.svg", alt: "A" } },
          { after: first.id },
        );
    });
    const figure = docSurface(page).locator(".muharrir-figure").first();
    await figure.locator("img").click();
    const handle = page.locator(".muharrir-media-handle[data-ready]");
    await expect(handle).toBeVisible();
    const caption = figure.locator(".muharrir-media__caption");
    expect(await caption.evaluate((el) => getComputedStyle(el, "::before").content)).toContain(
      lang === "ar" ? "تعليق" : "Add a caption",
    );
    const frame = await figure.locator(".muharrir-media__frame").boundingBox();
    const h = await handle.boundingBox();
    if (!frame || !h) throw new Error("no box");
    expect(Math.abs(h.y + h.height / 2 - (frame.y + frame.height))).toBeLessThanOrEqual(12);
    const corner = lang === "ar" ? frame.x : frame.x + frame.width;
    expect(Math.abs(h.x + h.width / 2 - corner)).toBeLessThanOrEqual(12);
  });
}

test("EC-TBL-12 the table tools step aside while words are typed and are back with the pointer", async ({
  page,
}) => {
  await open(page, "en", "/?table");
  const cell = docSurface(page).locator("td").first();
  await cell.click();
  const tools = page.locator(".muharrir-table-tools");
  await expect(tools).toBeVisible();
  await page.keyboard.type("abc");
  await expect(tools).toHaveCount(0);
  await cell.hover();
  const box = await cell.boundingBox();
  if (box) await page.mouse.move(box.x + 5, box.y + 5);
  await expect(tools).toBeVisible();
});

test("EC-CHT-01 a message starts at the composer's own edge, however wide it is", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.goto("/chat.html");
  const box = page.locator(".muharrir-chat").first();
  const words = box.locator("[contenteditable=true]");
  await words.click();
  await page.keyboard.type("hello");
  const at = await words.locator("p").boundingBox();
  const edge = await box.boundingBox();
  if (!at || !edge) throw new Error("no box");
  expect(at.x - edge.x).toBeLessThan(40);
});
