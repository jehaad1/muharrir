import { expect, type Page, test } from "@playwright/test";
import { docSurface } from "./helpers.ts";

/**
 * EC-SEC-07 · strict-CSP hosts. The page is served with `style-src-attr 'none'` in REPORT-ONLY mode, so every inline
 * `style` attribute a script writes (setAttribute / cssText / a serializer) raises a `securitypolicyviolation` event
 * we can read, without breaking the page. CSSOM writes (`el.style.x = …`) are allowed by that policy and do not count.
 */
async function strict(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const store: string[] = [];
    (window as unknown as { __csp: string[] }).__csp = store;
    document.addEventListener("securitypolicyviolation", (e) => {
      if (e.violatedDirective.startsWith("style-src-attr"))
        store.push((e.target as Element | null)?.tagName ?? "?");
    });
  });
  await page.route("**/*", async (route) => {
    if (route.request().resourceType() !== "document") return route.continue();
    const res = await route.fetch();
    await route.fulfill({
      response: res,
      headers: { ...res.headers(), "content-security-policy-report-only": "style-src-attr 'none'" },
    });
  });
}
const drain = (page: Page): Promise<string[]> =>
  page.evaluate(async () => {
    // A report is an event of its own: Safari sends it some time after the write.
    await new Promise((done) => setTimeout(done, 100));
    const store = (window as unknown as { __csp: string[] }).__csp;
    return store.splice(0);
  });

test("EC-SEC-07 the detector works: an inline style attribute written by a script is reported", async ({
  page,
}) => {
  await strict(page);
  await page.goto("/");
  await expect(docSurface(page)).toBeVisible();
  await drain(page);
  await page.evaluate(() => document.body.setAttribute("style", "color:red"));
  expect(await drain(page)).toEqual(["BODY"]);
});

test("EC-SEC-07 typing, formatting, menus, popovers and the palette write no inline style attribute", async ({
  page,
}) => {
  await strict(page);
  await page.goto("/");
  const surface = docSurface(page);
  await expect(surface).toBeVisible();
  await surface.locator("p").first().click();
  await page.keyboard.type("hello world");
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("ControlOrMeta+b");
  await expect(page.locator(".muharrir-bubble")).toBeVisible();
  await page.keyboard.press("ControlOrMeta+k"); // link popover
  await page.keyboard.press("Escape");
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/");
  await expect(page.getByRole("listbox").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.press("ControlOrMeta+Alt+k"); // command palette
  await page.keyboard.press("Escape");
  expect(await drain(page)).toEqual([]);
});

test("EC-SEC-07 tables are the documented exception: column widths and min-width are inline styles on <table> and <col>", async ({
  page,
}) => {
  await strict(page);
  await page.goto("/?table");
  await expect(docSurface(page).locator("table").first()).toBeVisible();
  const violations = new Set(await drain(page));
  expect(violations.size).toBeGreaterThan(0);
  for (const tag of violations) expect(["TABLE", "COL", "TD", "TH"]).toContain(tag);
});
