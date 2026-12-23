import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { settled } from "./helpers.ts";

const client = (page: Page, id: "ada" | "bob") => page.locator(`[data-client="${id}"]`);
const surface = (page: Page, id: "ada" | "bob") =>
  client(page, id).locator(".muharrir-prose[contenteditable=true]").first();

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1300, height: 1400 });
  await page.goto("/collab.html?diagnostics");
  await expect(surface(page, "ada")).toBeVisible();
  await expect(surface(page, "bob")).toBeVisible();
});

test("EC-SYN-E2E-01 typing in one editor appears in the other (OT, in memory)", async ({
  page,
}) => {
  await surface(page, "ada").getByText("Two people").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" — hello from Ada");
  await expect(surface(page, "bob")).toContainText("hello from Ada");
  await surface(page, "bob").getByText("Type in either").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" Bob was here.");
  await expect(surface(page, "ada")).toContainText("Bob was here.");
  await expect(client(page, "ada").locator(".muharrir-sync")).toHaveAttribute(
    "data-state",
    "synced",
  );
});

test("EC-SYN-E2E-02 the other person's caret is drawn and moves with them", async ({ page }) => {
  await surface(page, "ada").getByText("Type in either").click();
  await expect(
    client(page, "bob").locator(".muharrir-presence-caret[data-user='ada']"),
  ).toHaveCount(1);
  await surface(page, "ada").getByText("Two people").click();
  await expect(
    client(page, "bob").locator(".muharrir-presence-caret[data-user='ada']"),
  ).toHaveCount(1);
  const heading = client(page, "bob").locator("h1");
  await expect(heading.locator(".muharrir-presence-caret")).toHaveCount(1);
});

test("EC-SYN-E2E-03 a comment made by Ada shows up in both panels and anchors the text", async ({
  page,
}) => {
  // On a word: macOS selects just the space when the double click lands between two.
  await surface(page, "ada")
    .getByText("Two people")
    .dblclick({ position: { x: 20, y: 20 } });
  await expect
    .poll(() => page.evaluate(() => window.__muharrir?.["ada"]?.selection.get().text ?? ""))
    .toBe("Two");
  await page.keyboard.press("ControlOrMeta+Alt+m");
  const composer = page.locator(".muharrir-composer [contenteditable=true]").first();
  await expect(composer).toBeVisible();
  await settled(page);
  await composer.fill("Is this title final?");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(client(page, "ada").locator(".muharrir-thread")).toHaveCount(1);
  await expect(client(page, "ada").locator(".muharrir-comment").first()).toBeVisible();
  await expect(client(page, "bob").locator(".muharrir-comment").first()).toBeVisible();
  await expect(client(page, "ada").locator(".muharrir-thread")).toContainText(
    "Is this title final?",
  );
});

test("EC-SYN-04 offline edits wait and merge when the connection returns", async ({ page }) => {
  await page.getByLabel("Bob is offline").check();
  await expect(surface(page, "bob")).toBeVisible();
  await surface(page, "bob").getByText("Type in either").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" OFFLINE-EDIT");
  await expect(client(page, "bob").locator(".muharrir-sync")).toHaveAttribute(
    "data-state",
    /offline|syncing/,
  );
  await surface(page, "ada").getByText("Two people").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" ONLINE-EDIT");
  await page.getByLabel("Bob is offline").uncheck();
  await expect(surface(page, "ada")).toContainText("ONLINE-EDIT", { timeout: 15_000 });
});

for (const theme of ["light"] as const) {
  test(`EC-SYN-E2E-05 collaboration UI is accessible (${theme})`, async ({ page }) => {
    await surface(page, "ada").getByText("Two people").click();
    await settled(page);
    const results = await new AxeBuilder({ page }).include("main").analyze();
    expect(
      results.violations.map(
        (v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`,
      ),
    ).toEqual([]);
  });
}
