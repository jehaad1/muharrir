import AxeBuilder from "@axe-core/playwright";
import { devices, expect, type Page, test } from "@playwright/test";
import { settled } from "./helpers.ts";

const { defaultBrowserType: _ignored, ...pixel } = devices["Pixel 7"];
test.beforeEach(({ browserName }) => {
  test.skip(browserName !== "chromium", "Pixel emulation is Chromium-only");
});
test.use({ ...pixel });

const surface = (page: Page) => page.locator(".muharrir-prose[contenteditable=true]").first();

async function open(page: Page, query = ""): Promise<void> {
  await page.goto(`/expo.html${query}`);
  await expect(surface(page)).toBeVisible();
  await expect(page.getByLabel("events")).toContainText("ready");
}

const nativeLog = (page: Page, action: string): Promise<{ args: unknown }[]> =>
  page.evaluate((a) => (window.__native?.log ?? []).filter((l) => l.action === a), action);

test("EC-EXP-01 the simulator's props are bridge-safe (no function outside the named actions)", async ({
  page,
}) => {
  await open(page);
  expect(await page.evaluate(() => window.__native?.problems)).toEqual([]);
});

test("EC-EXP-06 typing reaches the native onChange action as JSON with meta", async ({ page }) => {
  await open(page);
  await surface(page).locator("p").first().click();
  await page.keyboard.press("End");
  await page.keyboard.type(" and more");
  await expect.poll(async () => (await nativeLog(page, "onChange")).length).toBeGreaterThan(0);
  const last = (await nativeLog(page, "onChange")).at(-1)?.args as {
    json: { type: string };
    meta: { dirty: boolean; version: number; source: string };
  };
  expect(last.json.type).toBe("doc");
  expect(JSON.stringify(last.json)).toContain("Start here and more");
  expect(last.meta.dirty).toBe(true);
  expect(last.meta.source).toBe("local");
});

test("EC-EXP-02 a snapshot request round-trips through the one-way handle and onEvent", async ({
  page,
}) => {
  await open(page);
  const json = await page.evaluate(() => window.__native?.snapshot());
  expect(JSON.stringify(json)).toContain("Native notes");
});

test("EC-EXP-03 the handle runs allow-listed commands and refuses others without throwing", async ({
  page,
}) => {
  await open(page);
  await page.evaluate(() => {
    window.__native?.handle()?.runCommand("selectAll");
    window.__native?.handle()?.runCommand("toggleBold");
    window.__native?.handle()?.runCommand("definitelyNotACommand");
  });
  await expect(page.getByLabel("events")).toContainText("error");
  const json = JSON.stringify(await page.evaluate(() => window.__native?.snapshot()));
  expect(json).toContain('"type":"bold"');
});

test("EC-EXP-04 the @ menu is fed by the native search action", async ({ page }) => {
  await open(page);
  await surface(page).locator("p").first().click();
  await page.keyboard.press("End");
  await page.keyboard.type(" @Ad");
  await expect(page.getByRole("option", { name: /Ada Lovelace/ })).toBeVisible();
  expect((await nativeLog(page, "searchUsers")).length).toBeGreaterThan(0);
  await page.keyboard.press("Enter");
  await expect(surface(page)).toContainText("Ada Lovelace");
});

test("EC-EXP-07 the native safe area reaches the editor and the docked toolbar's portal; axe is clean (RTL too)", async ({
  page,
}) => {
  await open(page, "?safe=34");
  await surface(page).locator("p").first().click();
  const toolbar = page.locator(".muharrir-mobile-toolbar");
  await expect(toolbar).toBeVisible();
  await settled(page);
  const paddingBottom = await toolbar.evaluate((el) =>
    Number.parseFloat(getComputedStyle(el).paddingBottom),
  );
  expect(paddingBottom).toBeGreaterThanOrEqual(34);
  for (const query of ["", "?rtl"]) {
    await open(page, query);
    await surface(page).locator("p").first().click();
    await expect(page.locator(".muharrir-mobile-toolbar")).toBeVisible();
    await settled(page);
    const results = await new AxeBuilder({ page }).disableRules(["region"]).analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.target}`)).toEqual([]);
  }
});
