import { expect, test } from "@playwright/test";

test.use({ baseURL: "http://localhost:3002" });

test("EC-NXT-01 Pages Router: the document is in the HTML before any JavaScript", async ({
  request,
}) => {
  const html = await (await request.get("/")).text();
  expect(html).toContain("Notes");
  expect(html).toContain("مرحبا");
  expect(html).not.toContain('contenteditable="true"');
});

test("EC-NXT-02 Pages Router: hydration is clean and typing works", async ({ page }) => {
  const problems: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning") problems.push(m.text());
  });
  page.on("pageerror", (e) => problems.push(e.message));
  await page.goto("/");
  const surface = page.locator("[contenteditable=true]").first();
  await expect(surface).toBeVisible();
  await surface.getByText("Notes").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" for today");
  await expect(page.locator("output")).toContainText("Notes for today");
  expect(problems.filter((p) => /hydrat|did not match|mismatch/i.test(p))).toEqual([]);
});

test("Pages Router: a published page is static and has no editor", async ({ page }) => {
  await page.goto("/published");
  await expect(page.getByRole("heading", { name: "Published" })).toBeVisible();
  await expect(page.locator("[contenteditable]")).toHaveCount(0);
});
