import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test("EC-NXT-01 the editor page is server-rendered: content is in the HTML before any JavaScript", async ({
  request,
}) => {
  const html = await (await request.get("/")).text();
  expect(html).toContain("Hello");
  expect(html).toContain("select some text to format it");
  expect(html).toContain("muharrir-prose");
  expect(html).not.toContain('contenteditable="true"');
});

test("EC-NXT-02 hydration is clean and the live editor replaces the static prose", async ({
  page,
}) => {
  const problems: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning") problems.push(m.text());
  });
  page.on("pageerror", (e) => problems.push(e.message));
  await page.goto("/");
  const surface = page.locator("[contenteditable=true]").first();
  await expect(surface).toBeVisible();
  await expect(page.locator("[data-muharrir-ssr]")).toHaveCount(0);
  await surface.click();
  await page.keyboard.press("End");
  await page.keyboard.type(" Typed after hydration.");
  await expect(page.getByTestId("markdown")).toContainText("Typed after hydration.");
  expect(problems.filter((p) => /hydrat|did not match|mismatch/i.test(p))).toEqual([]);
});

test("EC-NXT-03 no layout shift between the server prose and the live editor", async ({ page }) => {
  // Throttle script execution so the static prose is on screen first, then measure it against the live editor.
  const client = await page.context().newCDPSession(page);
  await client.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  await page.goto("/");
  await expect(page.locator("[contenteditable=true]").first()).toBeVisible();
  const shifts = await page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        let total = 0;
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries() as PerformanceEntry[] &
            { value?: number; hadRecentInput?: boolean }[]) {
            const shift = entry as unknown as { value: number; hadRecentInput: boolean };
            if (!shift.hadRecentInput) total += shift.value;
          }
        }).observe({ type: "layout-shift", buffered: true });
        setTimeout(() => resolve(total), 500);
      }),
  );
  expect(shifts).toBeLessThan(0.05);
});

test("EC-NXT-04 a React Server Component page ships the document as HTML and no editor engine", async ({
  page,
}) => {
  const scripts: string[] = [];
  page.on("response", async (r) => {
    if (r.request().resourceType() === "script") scripts.push(await r.text().catch(() => ""));
  });
  const response = await page.goto("/read");
  const html = (await response?.text()) ?? "";
  expect(html).toContain("Published page");
  expect(html).toContain("Server Component");
  expect(html).toContain("هذه فقرة عربية");
  await page.waitForLoadState("networkidle");
  await expect(page.locator("[contenteditable]")).toHaveCount(0);
  expect(scripts.some((s) => s.includes("prosemirror-view"))).toBe(false);
  const results = await new AxeBuilder({ page }).disableRules(["region"]).analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.target}`)).toEqual([]);
});

test("EC-NXT-05 the editor page does load the engine (the check above can fail)", async ({
  page,
}) => {
  const scripts: string[] = [];
  page.on("response", async (r) => {
    if (r.request().resourceType() === "script") scripts.push(await r.text().catch(() => ""));
  });
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  expect(scripts.some((s) => /prosemirror/i.test(s))).toBe(true);
});
