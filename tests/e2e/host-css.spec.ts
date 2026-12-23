import { expect, type Page, test } from "@playwright/test";

/**
 * EC-CSS (`docs/internals/platforms.md §8`): the editor must look the same under host stylesheets that reset everything.
 * Probes compare computed styles under each host with a clean page.
 */
const PROBES: Readonly<Record<string, readonly string[]>> = {
  ".muharrir-root": ["fontFamily", "fontSize", "lineHeight", "color"],
  ".muharrir-prose h1": ["fontSize", "fontWeight", "lineHeight"],
  ".muharrir-prose h2": ["fontSize", "fontWeight", "marginTop"],
  ".muharrir-prose p": ["marginTop", "fontSize"],
  ".muharrir-prose ul": ["listStyleType", "paddingInlineStart"],
  ".muharrir-prose ol": ["listStyleType", "paddingInlineStart"],
  ".muharrir-prose blockquote": ["borderInlineStartWidth", "paddingInlineStart"],
  ".muharrir-prose pre": ["fontFamily", "paddingTop", "backgroundColor"],
  ".muharrir-prose p code": ["fontFamily", "backgroundColor", "paddingInlineStart"],
  ".muharrir-prose a": ["color", "textDecorationLine"],
  ".muharrir-prose strong": ["fontWeight"],
  ".muharrir-prose em": ["fontStyle"],
  ".muharrir-prose u": ["textDecorationLine"],
  ".muharrir-prose s": ["textDecorationLine"],
  ".muharrir-prose hr": ["borderTopWidth", "borderTopStyle"],
  ".muharrir-prose td": ["borderTopWidth", "paddingTop", "borderCollapse"],
  ".muharrir-prose th": ["fontWeight", "backgroundColor"],
  ".muharrir-toolbar": ["paddingTop", "display", "backgroundColor"],
  ".muharrir-toolbar button": [
    "paddingTop",
    "borderTopLeftRadius",
    "minWidth",
    "minHeight",
    "cursor",
  ],
};

type Snapshot = Record<string, Record<string, string>>;

async function load(page: Page, query: string): Promise<Snapshot> {
  await page.goto(`/hostcss.html${query}`);
  await expect(page.locator(".muharrir-prose h1")).toBeVisible();
  await page.evaluate(() => window.__ready);
  // Time-based animations only: a scroll-linked one (the file name's fade) is a state and never "finishes".
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.timeline === document.timeline)
        .map((a) => a.finished.catch(() => undefined)),
    ),
  );
  const out: Snapshot = {};
  for (const [selector, props] of Object.entries(PROBES)) {
    const target = page.locator(selector).first();
    out[selector] =
      (await target.count()) === 0
        ? { missing: "true" }
        : await target.evaluate((el, names) => {
            const cs = getComputedStyle(el) as unknown as Record<string, string>;
            return Object.fromEntries(names.map((n) => [n, String(cs[n])]));
          }, props);
  }
  return out;
}

function diff(a: Snapshot, b: Snapshot): string[] {
  const out: string[] = [];
  for (const [selector, props] of Object.entries(a)) {
    for (const [prop, value] of Object.entries(props)) {
      const other = b[selector]?.[prop];
      if (other !== value) out.push(`${selector} ${prop}: ${value} → ${other}`);
    }
  }
  return out;
}

test.describe("EC-CSS host stylesheets", () => {
  let clean: Snapshot;
  test.beforeAll(async ({ browser, baseURL }) => {
    const page = await browser.newPage(baseURL ? { baseURL } : {});
    clean = await load(page, "?host=none");
    await page.close();
  });

  test("EC-CSS-01 baseline probes all exist", () => {
    for (const [selector, props] of Object.entries(clean)) {
      expect(props["missing"], selector).toBeUndefined();
    }
  });

  test("EC-CSS-02 a layered preflight (Tailwind v4 style, @layer base) cannot touch the editor", async ({
    page,
  }) => {
    expect(diff(clean, await load(page, "?host=layered"))).toEqual([]);
  });

  test("EC-CSS-03 an unlayered preflight (Tailwind v3 / normalize) breaks the layered build — documented, so use muharrir.flat.css", async ({
    page,
  }) => {
    expect(diff(clean, await load(page, "?host=flat")).length).toBeGreaterThan(3);
  });

  test("EC-CSS-04 the flat build survives an unlayered preflight when imported after it", async ({
    page,
  }) => {
    const flatClean = await load(page, "?host=none&css=flat");
    expect(diff(clean, flatClean)).toEqual([]);
    expect(diff(flatClean, await load(page, "?host=flat&css=flat"))).toEqual([]);
  });

  test("EC-CSS-05 the flat build survives a reset-everything stylesheet", async ({ page }) => {
    const flatClean = await load(page, "?host=none&css=flat");
    expect(diff(flatClean, await load(page, "?host=meyer&css=flat"))).toEqual([]);
  });
});
