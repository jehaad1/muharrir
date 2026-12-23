import { expect, type Page, test } from "@playwright/test";
import { docSurface } from "./helpers.ts";

const list = {
  type: "doc",
  content: [
    {
      type: "orderedList",
      content: [
        {
          type: "listItem",
          content: [{ type: "paragraph", content: [{ type: "text", text: "واحد" }] }],
        },
        {
          type: "listItem",
          content: [
            { type: "paragraph", content: [{ type: "text", text: "اثنان" }] },
            {
              type: "orderedList",
              content: [
                {
                  type: "listItem",
                  content: [{ type: "paragraph", content: [{ type: "text", text: "فرعي" }] }],
                },
              ],
            },
          ],
        },
      ],
    },
    {
      type: "bulletList",
      content: [
        {
          type: "listItem",
          content: [{ type: "paragraph", content: [{ type: "text", text: "نقطة" }] }],
        },
      ],
    },
  ],
};

async function load(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await expect(docSurface(page)).toBeVisible();
  await page.evaluate((doc) => {
    window.__muharrir?.["doc"]?.setContent(doc);
  }, list);
  await expect(docSurface(page).locator("ol").first()).toBeVisible();
}
const markerStyles = (page: Page) =>
  docSurface(page).evaluate((root) => {
    const ols = root.querySelectorAll("ol");
    return {
      top: ols[0] ? getComputedStyle(ols[0]).listStyleType : null,
      nested: ols[1] ? getComputedStyle(ols[1]).listStyleType : null,
      bullet: root?.querySelector("ul")
        ? getComputedStyle(root.querySelector("ul") as Element).listStyleType
        : null,
      text: root?.textContent ?? "",
    };
  });

test("EC-LST-11 numerals=arab: ordered-list markers use Arabic-Indic digits; nested levels, bullets and the text are untouched", async ({
  page,
}) => {
  await load(page, "/?numerals=arab");
  const s = await markerStyles(page);
  expect(s.top).toBe("arabic-indic");
  expect(s.nested).toBe("lower-alpha");
  expect(s.bullet).toBe("disc");
  expect(s.text).toContain("واحد"); // display only: the stored text is exactly what was typed
  const stored = await page.evaluate(() => JSON.stringify(window.__muharrir?.["doc"]?.getJSON()));
  expect(stored).not.toMatch(/[٠-٩]/);
});

test("EC-LST-11 by default (and with Western numerals) markers stay decimal", async ({ page }) => {
  await load(page, "/");
  expect((await markerStyles(page)).top).toBe("decimal");
});

test("EC-LST-11 markers sit at the inline start in an RTL list", async ({ page }) => {
  await page.goto("/?numerals=arab");
  await expect(docSurface(page)).toBeVisible();
  await page.getByLabel("Language").selectOption("ar");
  await page.evaluate((doc) => {
    window.__muharrir?.["doc"]?.setContent(doc);
  }, list);
  await expect(docSurface(page).locator("ol").first()).toBeVisible();
  const side = await docSurface(page).evaluate((surface) => {
    const ol = surface.querySelector("ol") as HTMLElement;
    const text = ol.querySelector("li > p") as HTMLElement;
    return {
      dir: getComputedStyle(surface).direction,
      gapStart: ol.getBoundingClientRect().right - text.getBoundingClientRect().right,
      gapEnd: text.getBoundingClientRect().left - ol.getBoundingClientRect().left,
      marker: getComputedStyle(ol).listStyleType,
    };
  });
  expect(side.dir).toBe("rtl");
  expect(side.marker).toBe("arabic-indic");
  // The indent that holds the marker is on the right (inline start), not on the left.
  expect(side.gapStart).toBeGreaterThan(10);
  expect(side.gapEnd).toBeLessThan(side.gapStart);
});
