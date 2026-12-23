import { expect, test } from "@playwright/test";

test("EC-DCX-06 DOCX round trip in a real browser (Blob, CompressionStream-free store path, editor schema)", async ({
  page,
}) => {
  await page.goto("/export.html");
  await expect(page.locator("[contenteditable=true]").first()).toBeVisible();
  await page.getByRole("button", { name: "Round-trip through DOCX" }).click();
  await expect(page.getByLabel("status")).toContainText("docx");
  // The imported document replaced the content: same structure in the live editor.
  const surface = page.locator("[contenteditable=true]").first();
  await expect(surface.locator("h1")).toHaveText("Export demo");
  await expect(surface.locator("ul li")).toHaveCount(2);
  await expect(surface.locator("ol li")).toHaveCount(2);
  await expect(surface.locator("a")).toHaveAttribute("href", "https://example.com");
  await expect(surface.locator("td", { hasText: "Apple" })).toBeVisible();
  const exported = await page.evaluate(() => window.__exported);
  expect(exported?.bytes).toBeGreaterThan(1500);
  expect(exported?.losses).toEqual([]);
  await page.getByRole("button", { name: "Table as CSV" }).click();
  await expect(page.getByLabel("status")).toContainText("Apple,3");
});
