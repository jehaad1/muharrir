import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { settled } from "./helpers.ts";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 700 });
  // The demo image lives on a host that is not reachable from the test machine: serve a small SVG instead.
  await page.route("https://example.com/**", (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="#cde"/></svg>',
    }),
  );
});

const open = async (page: Page, query = ""): Promise<void> => {
  await page.goto(`/compliance.html${query}`);
  await expect(page.locator(".muharrir-prose h1")).toBeVisible();
};

test("EC-MED-21 requireAlt: selecting an image without alt asks for it; Enter saves; the status chip is flagged until then", async ({
  page,
}) => {
  await open(page);
  const chip = page.locator(".muharrir-status__a11y");
  await expect(chip).toHaveAttribute("data-required", "");
  await page.locator("figure.muharrir-image img").click();
  const alt = page.getByRole("textbox", { name: "Alternative text" });
  await expect(alt).toBeFocused();
  await expect(alt).toHaveAttribute("placeholder", "Describe the image (Esc to skip)");
  await expect(alt).toHaveAttribute("aria-required", "true");
  await alt.fill("A cat on a sofa");
  await page.keyboard.press("Enter");
  await expect(page.locator("figure.muharrir-image img")).toHaveAttribute("alt", "A cat on a sofa");
  await expect(chip).toHaveCount(0); // lint is debounced; the finding is gone
});

test("EC-MED-21 requireAlt: Esc skips the prompt and 'Decorative image' resolves the finding", async ({
  page,
}) => {
  await open(page);
  await page.locator("figure.muharrir-image img").click();
  await expect(page.getByRole("textbox", { name: "Alternative text" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("textbox", { name: "Alternative text" })).toHaveCount(0);
  await page.locator("figure.muharrir-image img").click();
  // The image has a caption, but it is the image that is selected: its tools only, no text toolbar on top of them.
  await expect(page.locator(".muharrir-media-tools")).toBeVisible();
  await expect(page.locator(".muharrir-bubble:not(.muharrir-media-tools)")).toHaveCount(0);
  await page.getByRole("button", { name: "Decorative image" }).click();
  await expect(page.locator("figure.muharrir-image img")).toHaveAttribute("alt", "");
  await expect(page.locator(".muharrir-status__a11y")).toHaveCount(0);
});

test("EC-CMP-01 watermark slot: shown while read-only, absent while editing, inert, never part of the document", async ({
  page,
}) => {
  await open(page);
  await expect(page.getByTestId("muharrir-watermark")).toHaveCount(0);
  await open(page, "?readonly");
  const mark = page.getByTestId("muharrir-watermark");
  await expect(mark).toHaveAttribute("aria-hidden", "true");
  await expect(mark.locator(".muharrir-watermark__tile").first()).toHaveText(
    "Confidential: jane@acme.com",
  );
  expect(await mark.evaluate((el) => getComputedStyle(el).pointerEvents)).toBe("none");
  // The document itself is untouched by the label.
  await expect(page.locator(".muharrir-prose")).not.toContainText("Confidential");
  // Clicks reach the document through the layer (a link / the figure stays interactive).
  await page.locator("figure.muharrir-image img").click();
  await open(page, "?always");
  await expect(page.getByTestId("muharrir-watermark")).toHaveCount(1);
  await page.locator(".muharrir-prose p").first().click();
  await page.keyboard.type("typing works through the layer");
  await expect(page.locator(".muharrir-prose")).toContainText("typing works through the layer");
});

test("EC-CMP-01 visual + a11y: read-only watermark in light/dark × en/ar", async ({ page }) => {
  test.setTimeout(90_000);
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const rtl of [false, true]) {
      await open(page, `?readonly${rtl ? "&rtl" : ""}`);
      await settled(page);
      await page.locator(".muharrir-editor").screenshot({
        path: `.screenshots/compliance/watermark-${scheme}-${rtl ? "ar" : "en"}.png`,
      });
      // The watermark is pure decoration (WCAG 1.4.3 exempts it) and deliberately faint: axe cannot know that.
      const results = await new AxeBuilder({ page })
        .exclude(".muharrir-watermark")
        .disableRules(["region"])
        .analyze();
      expect(
        results.violations.map(
          (v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`,
        ),
      ).toEqual([]);
    }
  }
});
