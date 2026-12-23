import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { caretAtEnd, settled } from "./helpers.ts";

const surface = (page: Page) =>
  page.locator(".pg-doc .muharrir-prose[contenteditable=true]").first();
const panel = (page: Page) => page.locator(".muharrir-ai-result");

async function selectSentence(page: Page): Promise<void> {
  await surface(page).getByText("Select this sentence").dblclick();
  // ProseMirror observes the native double-click selection asynchronously.
  await expect
    .poll(() => page.evaluate(() => window.__muharrir?.["ai"]?.selection.range().empty))
    .toBe(false);
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 1000 });
  await page.goto("/ai.html?diagnostics");
  await expect(surface(page)).toBeVisible();
});

test("EC-AIX-E2E-01 ghost text appears after a pause, Tab accepts it as one undo step", async ({
  page,
}) => {
  await caretAtEnd(surface(page).getByText("a suggestion appears"));
  await page.keyboard.type(" now");
  await expect(page.locator(".muharrir-ghost")).toHaveText(/what makes it work/, { timeout: 5000 });
  await page.keyboard.press("Tab");
  await expect(surface(page)).toContainText("what makes it work");
  await expect(page.locator(".muharrir-ghost")).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(surface(page)).not.toContainText("what makes it work");
});

test("EC-AIX-E2E-02 Ctrl+J on a selection: Rewrite streams a preview with a diff; Replace commits; undo restores", async ({
  page,
}) => {
  await selectSentence(page);
  await page.keyboard.press("ControlOrMeta+j");
  const menu = page.getByRole("menu", { name: /AI actions/ });
  await expect(menu).toBeVisible();
  await settled(page);
  await menu.getByRole("menuitem", { name: "Rewrite" }).click();
  await expect(panel(page)).toBeVisible();
  await expect(panel(page).locator(".muharrir-ai-diff")).toContainText(/cleaner/, {
    timeout: 5000,
  });
  expect(await surface(page).innerText()).toContain("Select this sentence"); // untouched while previewing
  await settled(page);
  await panel(page).getByRole("button", { name: "Replace", exact: true }).click();
  await expect(panel(page)).toHaveCount(0);
  await expect(surface(page)).toContainText("A cleaner, clearer version of the text.");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(surface(page)).toContainText("Select this sentence");
});

test("EC-AIX-E2E-03 'Continue writing' inserts blocks below only when chosen; Discard leaves the document alone", async ({
  page,
}) => {
  await surface(page).getByText("AI in the editor").click();
  await page.keyboard.press("ControlOrMeta+j");
  await page.getByRole("menuitem", { name: "Continue writing" }).click();
  await expect(panel(page).getByText("first point")).toBeVisible({ timeout: 5000 });
  await settled(page);
  await panel(page).getByRole("button", { name: "Discard" }).click();
  await expect(panel(page)).toHaveCount(0);
  await expect(surface(page)).toBeFocused();
  await expect(surface(page)).not.toContainText("freshly written");
  await page.keyboard.press("ControlOrMeta+j");
  await page.getByRole("menuitem", { name: "Continue writing" }).click();
  await expect(panel(page).getByRole("button", { name: "Insert below" })).toBeVisible({
    timeout: 5000,
  });
  await settled(page);
  await panel(page).getByRole("button", { name: "Insert below" }).click();
  await expect(surface(page)).toContainText("freshly written paragraph");
  await expect(surface(page).locator("li")).toHaveCount(2);
});

test("EC-AIX-E2E-04 agent: goal → proposed change highlighted → Accept applies it as one undo step", async ({
  page,
}) => {
  await surface(page).getByText("AI in the editor").click();
  await page.keyboard.press("ControlOrMeta+Shift+j");
  const agent = page.locator(".muharrir-agent");
  await expect(agent).toBeVisible();
  await settled(page);
  await agent.getByLabel("Goal for the agent").fill("Add a summary at the end");
  await agent.getByRole("button", { name: "Start" }).click();
  await expect(agent.locator(".muharrir-agent__card")).toHaveCount(1, { timeout: 8000 });
  await expect(surface(page).locator("[data-flag-ai-pending]").first()).toBeVisible();
  expect(await surface(page).innerText()).not.toContain("Added by the agent");
  await agent.getByRole("button", { name: "Accept", exact: true }).click();
  await expect(surface(page)).toContainText("Added by the agent");
  await expect(surface(page).locator("[data-flag-ai-pending]")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await surface(page).click();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(surface(page)).not.toContainText("Added by the agent");
});

test("EC-AIX-E2E-05 the AI suggestions switch turns ghost text off", async ({ page }) => {
  await page.getByLabel("AI suggestions").uncheck();
  await caretAtEnd(surface(page).getByText("a suggestion appears"));
  await page.keyboard.type(" now");
  await page.waitForTimeout(700);
  await expect(page.locator(".muharrir-ghost")).toHaveCount(0);
});

for (const scheme of ["light", "dark"] as const) {
  test(`EC-AIX-E2E-06 AI menu, preview and agent are accessible (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await selectSentence(page);
    await page.keyboard.press("ControlOrMeta+j");
    await expect(page.getByRole("menu", { name: /AI actions/ })).toBeVisible();
    await settled(page);
    let results = await new AxeBuilder({ page }).disableRules(["region"]).analyze();
    expect(
      results.violations.map(
        (v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`,
      ),
    ).toEqual([]);
    await page.getByRole("menuitem", { name: "Rewrite" }).click();
    await expect(panel(page).locator(".muharrir-ai-diff")).toBeVisible({ timeout: 5000 });
    await settled(page);
    results = await new AxeBuilder({ page }).disableRules(["region"]).analyze();
    expect(
      results.violations.map(
        (v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`,
      ),
    ).toEqual([]);
    await panel(page).getByRole("button", { name: "Discard" }).click();
    await surface(page).click();
    await page.keyboard.press("ControlOrMeta+Shift+j");
    await expect(page.locator(".muharrir-agent")).toBeVisible();
    await settled(page);
    results = await new AxeBuilder({ page }).disableRules(["region"]).analyze();
    expect(
      results.violations.map(
        (v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`,
      ),
    ).toEqual([]);
  });
}

test("EC-AIX-E2E-07 Arabic UI: labels are translated and the menu works", async ({ page }) => {
  await page.getByLabel("Arabic UI").check();
  await expect(surface(page)).toBeVisible();
  await selectSentence(page);
  await page.keyboard.press("ControlOrMeta+j");
  await expect(page.getByRole("menu", { name: "إجراءات الذكاء الاصطناعي" })).toBeVisible();
  await settled(page);
  await page.getByRole("menuitem", { name: "ترجمة" }).click();
  await expect(page.getByLabel("اللغة")).toBeVisible();
});
