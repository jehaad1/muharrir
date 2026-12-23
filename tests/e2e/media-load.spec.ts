import { mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { docSurface, settled } from "./helpers.ts";

/** A 2×2 PNG. */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFklEQVR4nGP8z8Dwn4EIwMRAIhh6CgAmoQEC4eLQ/QAAAABJRU5ErkJggg==",
  "base64",
);

async function show(page: Page, src: string): Promise<void> {
  await page.evaluate((url) => {
    const muharrir = (
      window as unknown as { __muharrir?: { doc?: { setContent(c: unknown): void } } }
    ).__muharrir;
    muharrir?.doc?.setContent({
      type: "doc",
      content: [
        { type: "image", attrs: { src: url, alt: "Remote picture" } },
        { type: "paragraph", content: [{ type: "text", text: "after" }] },
      ],
    });
  }, src);
}

const figure = (page: Page) => docSurface(page).locator("figure.muharrir-image");

test("EC-MED-18 a 404 right after upload is retried with backoff and then loads", async ({
  page,
}) => {
  let hits = 0;
  await page.route("**/cdn/late.png*", (route) => {
    hits += 1;
    return hits <= 2
      ? route.fulfill({ status: 404, body: "not yet" })
      : route.fulfill({ status: 200, contentType: "image/png", body: PNG });
  });
  await page.goto("/?media");
  await expect(docSurface(page)).toBeVisible();
  await show(page, "/cdn/late.png");
  await expect(figure(page)).toHaveAttribute("data-load-state", "ready", { timeout: 9000 });
  expect(hits).toBe(3);
  expect(
    await figure(page)
      .locator("img")
      .evaluate((el: HTMLImageElement) => el.naturalWidth),
  ).toBe(2);
});

for (const [scheme, rtl] of [
  ["light", false],
  ["dark", true],
] as const) {
  test(`EC-MED-18 a media that never loads shows a clear box with Retry (${scheme}${rtl ? ", RTL" : ""})`, async ({
    page,
  }) => {
    test.setTimeout(40_000);
    await page.emulateMedia({ colorScheme: scheme });
    let hits = 0;
    let healthy = false;
    await page.route("**/cdn/gone.png*", (route) => {
      hits += 1;
      return healthy
        ? route.fulfill({ status: 200, contentType: "image/png", body: PNG })
        : route.fulfill({ status: 404, body: "gone" });
    });
    await page.goto("/?media");
    await expect(docSurface(page)).toBeVisible();
    await page.getByLabel("Theme").selectOption(scheme);
    if (rtl) await page.getByLabel("Language").selectOption("ar");
    await expect(docSurface(page)).toBeVisible();
    await show(page, "/cdn/gone.png");
    // While it is retried, no broken-picture glyph or alternative text: a quiet skeleton holds the place.
    await expect(figure(page)).toHaveAttribute("data-load-state", "retrying");
    expect(
      await figure(page)
        .locator("img")
        .evaluate((el) => getComputedStyle(el).opacity),
    ).toBe("0");
    expect(
      await figure(page)
        .locator(".muharrir-media__frame")
        .evaluate((el) => el.getBoundingClientRect().height),
    ).toBeGreaterThanOrEqual(120);
    const error = figure(page).locator(".muharrir-media__error");
    await expect(error).toBeVisible({ timeout: 15_000 });
    expect(hits).toBe(6); // the first load + five retries
    await expect(page.locator(".muharrir-toast")).toHaveCount(0); // said in place, not again in a toast
    await settled(page);
    const { violations } = await new AxeBuilder({ page }).disableRules(["region"]).analyze();
    expect(violations.map((v) => v.id)).toEqual([]);
    mkdirSync(".screenshots/media-load", { recursive: true });
    await figure(page).screenshot({
      path: `.screenshots/media-load/media-load-error-${scheme}${rtl ? "-ar" : "-en"}.png`,
    });
    healthy = true;
    await error.getByRole("button", { name: /Try again|حاول مرة أخرى/ }).click();
    await expect(figure(page)).toHaveAttribute("data-load-state", "ready");
    await expect(error).toBeHidden();
  });
}

test("EC-MED-19 private media is shown through the signed URL while the document keeps the stable src", async ({
  page,
}) => {
  await page.route("**/private/a.png*", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PNG }),
  );
  await page.goto("/?media=signed");
  await expect(docSurface(page)).toBeVisible();
  await show(page, "https://private.test/a.png");
  await expect(figure(page)).toHaveAttribute("data-load-state", "ready");
  await expect(figure(page).locator("img")).toHaveAttribute("src", "/private/a.png?sig=1");
  const stored = await page.evaluate(() => {
    const muharrir = (window as unknown as { __muharrir?: { doc?: { getHTML(): string } } })
      .__muharrir;
    return muharrir?.doc?.getHTML() ?? "";
  });
  expect(stored).toContain("https://private.test/a.png");
  expect(stored).not.toContain("sig=1");
});

test("EC-MED-04 dropping an image URL (a drag from another tab) inserts an image, one undo removes it", async ({
  page,
}) => {
  await page.route("https://images.test/**", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PNG }),
  );
  await page.goto("/");
  await expect(docSurface(page)).toBeVisible();
  const before = await figure(page).count();
  await page.evaluate(() => {
    const surface = document.querySelector<HTMLElement>(".pg-doc [contenteditable=true]");
    if (!surface) throw new Error("no surface");
    const dt = new DataTransfer();
    dt.setData("text/uri-list", "https://images.test/photos/sunset_beach.png");
    dt.setData("text/plain", "https://images.test/photos/sunset_beach.png");
    const rect = surface.getBoundingClientRect();
    surface.dispatchEvent(
      new DragEvent("drop", {
        bubbles: true,
        cancelable: true,
        dataTransfer: dt,
        clientX: rect.left + 60,
        clientY: rect.top + 60,
      }),
    );
  });
  await expect(figure(page)).toHaveCount(before + 1);
  await expect(figure(page).first().locator("img")).toHaveAttribute(
    "src",
    "https://images.test/photos/sunset_beach.png",
  );
  await expect(figure(page).first().locator("img")).toHaveAttribute("alt", "sunset beach");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(figure(page)).toHaveCount(before);
});
