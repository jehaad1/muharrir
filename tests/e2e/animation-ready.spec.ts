import { expect, test } from "@playwright/test";
import { settled } from "./helpers.ts";

test("settled waits for positioning before observing the overlay entry animation", async ({
  page,
}) => {
  await page.setContent(`
    <style>
      @keyframes entry { from { opacity: 0 } to { opacity: 1 } }
      .muharrir-menu { opacity: 0 }
      .muharrir-menu[data-ready] { opacity: 1; animation: entry 150ms linear }
    </style>
    <div class="muharrir-menu">Pending positioning</div>
  `);
  await page.locator(".muharrir-menu").evaluate((el) => {
    setTimeout(() => el.setAttribute("data-ready", ""), 250);
  });
  await settled(page);
  // Immediate assertions: polling here would conceal an early return from settled().
  expect(await page.locator(".muharrir-menu").getAttribute("data-ready")).toBe("");
  expect(await page.locator(".muharrir-menu").evaluate((el) => getComputedStyle(el).opacity)).toBe(
    "1",
  );
});
