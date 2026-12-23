import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { caretAtEnd, rect, settled } from "./helpers.ts";

/** `/customize.html`: one small editor per way to change the editor from the outside. */
const part = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const surface = (page: Page, name: string) =>
  part(page, name).locator("[contenteditable=true]").first();
const slash = (page: Page) => page.locator(".muharrir-slash");

const open = async (page: Page, query = ""): Promise<void> => {
  await page.goto(`/customize.html${query}`);
  await expect(page.locator("[contenteditable=true]").first()).toBeVisible();
};

test("tokens recolor one editor and leave the others alone", async ({ page }) => {
  await open(page);
  const color = (name: string) =>
    part(page, name)
      .locator(".muharrir-root")
      .first()
      .evaluate((el) => getComputedStyle(el).getPropertyValue("--muharrir-accent").trim());
  expect(await color("Tokens")).toBe("#0b6e55");
  expect(await color("Items")).not.toBe("#0b6e55");
  await expect(surface(page, "Tokens").locator("a")).toHaveCSS("color", "rgb(11, 110, 85)");
});

test("a row of the host's own runs from the slash menu, the toolbar and the palette", async ({
  page,
}) => {
  await open(page);
  const text = surface(page, "Items");
  await caretAtEnd(text.locator("p").first());
  await page.keyboard.type("/");
  await expect(slash(page)).toBeVisible();
  await expect(slash(page).getByRole("group").first()).toHaveAccessibleName("Lists");
  await expect(slash(page).getByRole("option", { name: "Table of contents" })).toHaveCount(0);
  await page.keyboard.type("sign");
  await slash(page).getByRole("option", { name: "Signature" }).click();
  await expect(text).toContainText("Signed by Ada Lovelace");
  await part(page, "Items").getByRole("button", { name: "Signature" }).click();
  await expect(text).toContainText("Ada LovelaceAda Lovelace");
  await page.keyboard.press("ControlOrMeta+Alt+k");
  await page.getByRole("combobox").fill("signature");
  await expect(page.getByRole("option", { name: "Signature" })).toBeVisible();
});

test("a row of the host's own acts on the block whose menu it is in", async ({ page }) => {
  await open(page);
  await caretAtEnd(surface(page, "Items").locator("p").first());
  await page.keyboard.press("ControlOrMeta+/");
  const menu = page.getByRole("menu");
  await expect(menu.getByText("Language")).toHaveCount(0);
  await menu.getByText("Mark as important").click();
  await expect(surface(page, "Items").locator("[data-id]").first()).toHaveAttribute(
    "data-bg",
    "yellow-bg",
  );
});

test("slots, components and class names land where they belong", async ({ page }) => {
  await open(page);
  const slots = part(page, "Slots");
  const [head, text, foot] = await Promise.all([
    rect(slots.getByText("Weekly notes")),
    rect(slots.locator("[contenteditable=true]")),
    rect(slots.getByRole("button", { name: "Keep writing" })),
  ]);
  expect(head.bottom).toBeLessThanOrEqual(text.top + 1);
  expect(text.bottom).toBeLessThanOrEqual(foot.top + 1);
  const components = part(page, "Components");
  await expect(components.getByRole("status").filter({ hasText: "/ 100" })).toBeVisible();
  await expect(components.locator(".muharrir-status")).toHaveCount(0);
  await expect(part(page, "Class names").locator(".muharrir-editor.cz-paper")).toHaveCSS(
    "border-top-color",
    "rgba(0, 0, 0, 0)",
  );
});

test("a block of the host's own is in the document and in the slash menu", async ({ page }) => {
  await open(page);
  const text = surface(page, "Your own block");
  await expect(text).toContainText("Two spoons, four minutes, no sugar.");
  await caretAtEnd(text.locator("p").first());
  await page.keyboard.press("Enter");
  await page.keyboard.type("/recipe");
  await slash(page).getByRole("option", { name: "Recipe" }).click();
  await expect(text.locator(".muharrir-island")).toHaveCount(2);
});

test("EC-NST-14 a card shows its text once, on the page's own surface, and opens without moving", async ({
  page,
}) => {
  // Short enough that the card starts out of reach and is still the static text when it is first looked at.
  await page.setViewportSize({ width: 900, height: 300 });
  await open(page, "?theme=dark");
  const card = surface(page, "Your own block").locator(".muharrir-island");
  await expect(card.locator("[contenteditable=true]")).toHaveCount(0);
  const look = async () => ({
    box: await card.evaluate((el) => [el.offsetHeight, el.querySelector("p")?.offsetTop]),
    surfaces: await card.evaluate((el) =>
      [...el.querySelectorAll(".muharrir-root")].map((r) => getComputedStyle(r).backgroundColor),
    ),
    color: await card
      .locator("p")
      .first()
      .evaluate((el) => getComputedStyle(el).color),
  });
  await expect(card.locator("p")).toHaveCount(1);
  await expect(
    card.getByText("Two spoons", { exact: false }).filter({ visible: true }),
  ).toHaveCount(1);
  const still = await look();
  expect(new Set(still.surfaces)).toEqual(new Set(["rgba(0, 0, 0, 0)"]));
  await card.scrollIntoViewIfNeeded();
  await expect(card.locator("[contenteditable=true]")).toHaveCount(1);
  await settled(page);
  expect(await look()).toEqual(still);
});

for (const [variant, query] of [
  ["en-light", ""],
  ["ar-dark", "?locale=ar&theme=dark"],
] as const)
  test(`the customize page is accessible and fits a phone (${variant})`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, query);
    await settled(page);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(wide).toBeLessThanOrEqual(390);
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.target}`)).toEqual([]);
  });
