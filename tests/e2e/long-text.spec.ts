import { expect, type Page, test } from "@playwright/test";
import { docSurface } from "./helpers.ts";

const LONG_WORD = "ذ".repeat(300);
const LONG_URL = `https://example.com/${"segment-".repeat(80)}end?q=${"x".repeat(200)}#frag`;
const doc = {
  type: "doc",
  content: [
    { type: "paragraph", content: [{ type: "text", text: `start ${"w".repeat(400)} end` }] },
    {
      type: "paragraph",
      content: [
        { type: "text", text: "link: " },
        { type: "text", text: LONG_URL, marks: [{ type: "link", attrs: { href: LONG_URL } }] },
      ],
    },
    { type: "paragraph", content: [{ type: "text", text: LONG_WORD }] },
    {
      type: "bulletList",
      content: [
        {
          type: "listItem",
          content: [{ type: "paragraph", content: [{ type: "text", text: "u".repeat(500) }] }],
        },
      ],
    },
  ],
};

async function open(page: Page, rtl: boolean): Promise<void> {
  await page.setViewportSize({ width: 900, height: 800 });
  await page.goto("/");
  await expect(docSurface(page)).toBeVisible();
  if (rtl) await page.getByLabel("Language").selectOption("ar");
  await page.evaluate((d) => {
    window.__muharrir?.["doc"]?.setContent(d);
  }, doc);
  await expect(docSurface(page).locator("a")).toBeVisible();
}

for (const rtl of [false, true]) {
  test(`EC-LNK-10 EC-POS-24 long words and URLs wrap inside the page, no horizontal scroll (${rtl ? "RTL" : "LTR"})`, async ({
    page,
  }) => {
    await open(page, rtl);
    const m = await docSurface(page).evaluate((surface) => {
      const rect = surface.getBoundingClientRect();
      const blocks = Array.from(surface.querySelectorAll("p, li")).map((el) => {
        const r = el.getBoundingClientRect();
        return { left: r.left - rect.left, right: rect.right - r.right };
      });
      return {
        scrollW: surface.scrollWidth,
        clientW: surface.clientWidth,
        pageScroll: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        overflowing: blocks.filter((b) => b.left < -1 || b.right < -1).length,
        linkHeight: (surface.querySelector("a") as HTMLElement).getBoundingClientRect().height,
      };
    });
    expect(m.scrollW).toBeLessThanOrEqual(m.clientW + 1);
    expect(m.pageScroll).toBeLessThanOrEqual(1);
    expect(m.overflowing).toBe(0);
    expect(m.linkHeight).toBeGreaterThan(30); // the URL really did wrap onto several lines
  });
}

test("EC-LNK-10 the link popover for a very long URL stays inside the viewport and keeps the page free of horizontal scroll", async ({
  page,
}) => {
  await open(page, false);
  await docSurface(page).locator("a").click();
  await page.keyboard.press("ControlOrMeta+k");
  const dialog = page.getByRole("dialog").or(page.locator(".muharrir-link-popover")).first();
  await expect(dialog).toBeVisible();
  const box = await dialog.boundingBox();
  const vp = page.viewportSize();
  if (!box || !vp) throw new Error("no layout");
  expect(box.x).toBeGreaterThanOrEqual(-1);
  expect(box.x + box.width).toBeLessThanOrEqual(vp.width + 1);
  const pageScroll = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(pageScroll).toBeLessThanOrEqual(1);
});
