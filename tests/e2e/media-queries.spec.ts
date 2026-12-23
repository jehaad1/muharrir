import { expect, test } from "@playwright/test";
import { docSurface } from "./helpers.ts";

test("EC-RCT-06 prefers-color-scheme and prefers-reduced-motion changes apply live, without remounting the editor", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1200, height: 900 });
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "no-preference" });
  await page.goto("/");
  await page.getByLabel("Theme").selectOption("system");
  await expect(docSurface(page)).toBeVisible();
  await docSurface(page).evaluate((el) => el.setAttribute("data-probe", "same-node"));
  const read = () =>
    page
      .locator(".pg-doc .muharrir-root")
      .first()
      .evaluate((el) => {
        const s = getComputedStyle(el);
        return {
          bg: s.getPropertyValue("--muharrir-bg").trim(),
          motion: s.getPropertyValue("--muharrir-duration-fast").trim(),
        };
      });
  const light = await read();
  await page.emulateMedia({ colorScheme: "dark" });
  await expect.poll(async () => (await read()).bg).not.toBe(light.bg); // colors follow the OS live
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect.poll(async () => (await read()).motion).not.toBe(light.motion); // motion tokens collapse live
  expect(await docSurface(page).getAttribute("data-probe")).toBe("same-node"); // same DOM node: no remount
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "no-preference" });
  await expect.poll(async () => (await read()).bg).toBe(light.bg);
});
