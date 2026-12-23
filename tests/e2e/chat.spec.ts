import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { settled } from "./helpers.ts";

const input = (page: Page) => page.locator(".muharrir-chat .muharrir-prose[contenteditable=true]");
const send = (page: Page) => page.locator(".muharrir-chat__send");
const messages = (page: Page) => page.getByTestId("message");

async function open(page: Page, query = ""): Promise<void> {
  await page.setViewportSize({ width: 800, height: 700 });
  await page.goto(`/chat.html${query}`);
  await expect(input(page)).toBeVisible();
}

test("EC-CHT-01 Enter sends and clears, Shift+Enter is a newline, the message renders as static content", async ({
  page,
}) => {
  await open(page);
  await input(page).click();
  await page.keyboard.type("first line");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("second line");
  await expect(messages(page)).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(messages(page)).toHaveCount(1);
  await expect(messages(page).first()).toContainText("first line");
  await expect(messages(page).first()).toContainText("second line");
  await expect(input(page)).toHaveText("");
  // The message list holds no live editor, only the composer does.
  await expect(page.locator("[contenteditable=true]")).toHaveCount(1);
});

test("EC-CHT-01 ⌘/Ctrl+Enter mode: plain Enter is a newline", async ({ page }) => {
  await open(page, "?mod");
  await input(page).click();
  await page.keyboard.type("a");
  await page.keyboard.press("Enter");
  await page.keyboard.type("b");
  await expect(messages(page)).toHaveCount(0);
  await page.keyboard.press("Control+Enter");
  await expect(messages(page)).toHaveCount(1);
});

test("EC-CHT-03 a failed send keeps the text, shows an alert and the retry succeeds once", async ({
  page,
}) => {
  await open(page, "?fail");
  await input(page).click();
  await page.keyboard.type("do not lose me");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert")).toContainText("Network unreachable");
  await expect(input(page)).toContainText("do not lose me");
  await expect(messages(page)).toHaveCount(0);
  await send(page).click(); // the button now reads "Retry"
  await expect(messages(page)).toHaveCount(1);
  await expect(page.getByLabel("Send calls")).toHaveText("2");
});

test("EC-CHT-04 a double Enter sends one message", async ({ page }) => {
  await open(page);
  await input(page).click();
  await page.keyboard.type("once");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await expect(messages(page)).toHaveCount(1);
  await expect(page.getByLabel("Send calls")).toHaveText("1");
});

test("EC-CHT-07 attachments go to the tray and are sent beside the message", async ({ page }) => {
  await open(page);
  await page.locator('.muharrir-chat input[type="file"]').setInputFiles({
    name: "photo.png",
    mimeType: "image/png",
    buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]),
  });
  await expect(page.locator(".muharrir-chat__file")).toContainText("photo.png");
  await expect(page.locator(".muharrir-chat__file")).toHaveAttribute("data-status", "done");
  await send(page).click();
  await expect(messages(page)).toHaveCount(1);
  await expect(messages(page).first()).toContainText("1 attachment");
  await expect(page.locator(".muharrir-chat__file")).toHaveCount(0);
});

test("EC-CHT-15 the counter appears near the limit and blocks sending when over", async ({
  page,
}) => {
  await open(page);
  await input(page).click();
  await page.keyboard.type("x".repeat(58));
  await expect(page.locator(".muharrir-chat__counter")).toHaveText("58 of 60");
  await page.keyboard.type("yyyy");
  await expect(page.locator(".muharrir-chat__counter")).toHaveAttribute("data-over", "");
  await expect(send(page)).toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("Enter");
  await expect(messages(page)).toHaveCount(0);
});

test("EC-CHT-13 typing events are throttled and carry no content", async ({ page }) => {
  await open(page);
  await input(page).click();
  await page.keyboard.type("abc");
  await expect(page.getByLabel("Typing events")).toHaveText("true");
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Typing events")).toHaveText("true,false");
});

for (const [name, query] of [
  ["light/en", ""],
  ["dark/ar", "?locale=ar&theme=dark"],
] as const) {
  test(`EC-CHT-16 the composer is accessible and legible (${name})`, async ({ page }) => {
    await open(page, query);
    await input(page).click();
    await page.keyboard.type("hello");
    await settled(page);
    await expect(input(page)).toHaveAttribute("aria-label", /.+/);
    await expect(send(page)).toHaveAccessibleName(/.+/);
    const results = await new AxeBuilder({ page }).disableRules(["region"]).analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.target}`)).toEqual([]);
    await page.screenshot({
      path: `.screenshots/chat/chat-${name.replace("/", "-")}.png`,
      fullPage: false,
    });
  });
}
