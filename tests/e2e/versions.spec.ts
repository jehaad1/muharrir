import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { settled } from "./helpers.ts";

const surface = (page: Page) => page.locator(".muharrir-prose[contenteditable=true]");
const panel = (page: Page) => page.locator(".muharrir-versions");

async function open(page: Page, query = ""): Promise<void> {
  await page.setViewportSize({ width: 1200, height: 800 });
  await page.goto(`/versions.html${query}`);
  await expect(surface(page)).toBeVisible();
}

test("EC-VER-01 save a named version, edit, see exactly what changed, restore in one undoable step", async ({
  page,
}) => {
  await open(page);
  await expect(panel(page)).toContainText("No saved versions yet.");
  await panel(page).getByLabel("Name this version (optional)").fill("Before the rewrite");
  await panel(page).getByRole("button", { name: "Save version" }).click();
  await expect(panel(page).getByRole("button", { name: /Before the rewrite/ })).toBeVisible();
  await expect(panel(page)).toContainText("Ada");

  await surface(page).locator("p").first().click();
  await page.keyboard.press("End");
  await page.keyboard.type(" Actually, Friday.");
  await panel(page)
    .getByRole("button", { name: /Before the rewrite/ })
    .click();
  const diff = panel(page).getByRole("list", { name: "Changes since this version" });
  await expect(diff).toContainText("Changed");
  await expect(diff.locator("ins")).toContainText("Actually, Friday.");

  await panel(page).getByRole("button", { name: "Restore this version" }).click();
  await expect(surface(page)).not.toContainText("Friday");
  await expect(panel(page).getByRole("status")).toContainText("Version restored");
  // The restore snapshotted the edited state first and is ONE undo step.
  await expect(panel(page).getByRole("button", { name: /Before restore/ })).toBeVisible();
  await surface(page).locator("p").first().click();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(surface(page)).toContainText("Actually, Friday.");
});

test("EC-VER-02 an identical version offers no restore; a removed block shows as removed", async ({
  page,
}) => {
  await open(page);
  await panel(page).getByRole("button", { name: "Save version" }).click();
  await panel(page)
    .getByRole("button", { name: /Automatic snapshot/ })
    .click();
  await expect(panel(page)).toContainText("Identical to the current document.");
  await expect(panel(page).getByRole("button", { name: "Restore this version" })).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  await surface(page).locator("h1").click();
  await page.keyboard.press("Home");
  await page.keyboard.press("Shift+End");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Backspace");
  await panel(page)
    .getByRole("button", { name: /Automatic snapshot/ })
    .click();
  await expect(panel(page).locator(".muharrir-diff__row").first()).toBeVisible();
});

for (const [name, query] of [
  ["light/en", ""],
  ["dark/ar", "?locale=ar&theme=dark"],
] as const) {
  test(`EC-VER-03 the history panel is accessible and legible (${name})`, async ({ page }) => {
    await open(page, query);
    const save = page.locator(".muharrir-versions__save button");
    await save.click();
    await surface(page).locator("p").first().click();
    await page.keyboard.press("End");
    await page.keyboard.type(" more");
    await panel(page).locator(".muharrir-versions__item").first().click();
    await settled(page);
    const results = await new AxeBuilder({ page }).disableRules(["region"]).analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.target}`)).toEqual([]);
    await page.screenshot({ path: `.screenshots/versions/versions-${name.replace("/", "-")}.png` });
  });
}
