import { expect, test } from "@playwright/test";
import { docSurface } from "./helpers.ts";

test("equations show their source until the host's renderer has loaded, then they are drawn", async ({
  page,
}) => {
  await page.goto("/");
  const equation = docSurface(page).locator(".muharrir-math");
  await expect(equation.locator("code")).toHaveText("e^{i\\pi} + 1 = 0");
  await page.goto("/?math");
  await expect(equation.locator(".katex")).toHaveCount(1);
  await expect(equation.locator("code")).toHaveCount(0);
});

test("an equation is drawn again while its source is typed, and Escape puts the old one back", async ({
  page,
}) => {
  await page.goto("/?math");
  const equation = docSurface(page).locator(".muharrir-math");
  await expect(equation.locator(".katex")).toHaveCount(1);
  await equation.click();
  const field = equation.getByRole("textbox");
  await field.fill("x^2");
  await expect(equation.locator("annotation")).toHaveText("x^2");
  await field.press("Escape");
  await expect(field).toHaveCount(0);
  await expect(equation.locator("annotation")).toHaveText("e^{i\\pi} + 1 = 0");
});
