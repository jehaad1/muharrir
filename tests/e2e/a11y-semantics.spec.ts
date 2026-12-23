import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { docSurface } from "./helpers.ts";

const surface = (page: Page) => docSurface(page);
const live = (page: Page) => page.locator("[role=status].muharrir-sr-only").first();

async function open(page: Page, query = ""): Promise<void> {
  await page.setViewportSize({ width: 1200, height: 1000 });
  await page.goto(`/${query}`);
  await expect(surface(page)).toBeVisible();
}

const setDoc = (page: Page, content: unknown): Promise<void> =>
  page.evaluate((json) => {
    window.__muharrir?.["doc"]?.setContent(json as never);
  }, content);

const task = (checked: boolean, text: string) => ({
  type: "taskItem",
  attrs: { checked },
  content: [{ type: "paragraph", content: [{ type: "text", text }] }],
});

test("EC-A11-07 task items are real checkboxes with state, in edit and read-only mode", async ({
  page,
}) => {
  await open(page);
  await setDoc(page, {
    type: "doc",
    content: [{ type: "taskList", content: [task(true, "Done item"), task(false, "Open item")] }],
  });
  const done = page.getByRole("checkbox", { name: /Done item/ });
  const todo = page.getByRole("checkbox", { name: /Open item/ });
  await expect(done).toBeChecked();
  await expect(todo).not.toBeChecked();
  // Edit mode: a click toggles it and the document follows.
  await todo.click();
  await expect(todo).toBeChecked();
  expect(
    await page.evaluate(
      () => window.__muharrir?.["doc"]?.getJSON().content?.[0]?.content?.[1]?.attrs?.checked,
    ),
  ).toBe(true);
  // Read-only: the state is still exposed, and it cannot be changed.
  await page.evaluate(() => window.__muharrir?.["doc"]?.setMode("readOnly"));
  await expect(done).toBeChecked();
  await done.click({ force: true });
  await expect(done).toBeChecked();
  expect(
    await page.evaluate(
      () => window.__muharrir?.["doc"]?.getJSON().content?.[0]?.content?.[0]?.attrs?.checked,
    ),
  ).toBe(true);
});

test("EC-A11-08 table header cells are columnheaders, the grid is navigable by Tab, counts are structural", async ({
  page,
}) => {
  await open(page, "?table");
  const table = surface(page).locator("table").first();
  // The editing surface is a `role=textbox`, whose subtree some tools treat as presentational: assert the markup itself.
  await expect(table.locator("th")).toHaveCount(3);
  await expect(table.locator("th[scope='col']")).toHaveCount(3);
  await expect(table.locator("td")).toHaveCount(6);
  await expect(table.locator("tr")).toHaveCount(3);
  // Tab moves cell to cell (and a new row appears from the last cell, as in a spreadsheet).
  await table.getByRole("cell", { name: "Tables" }).click();
  await page.keyboard.press("Tab");
  await expect(
    surface(page).locator("td:has(p:has-text('Done')), td:has-text('Done')").first(),
  ).toBeVisible();
  const caret = await page.evaluate(() => getSelection()?.anchorNode?.textContent);
  expect(caret).toBe("Done");
  await page.keyboard.press("Shift+Tab");
  expect(await page.evaluate(() => getSelection()?.anchorNode?.textContent)).toBe("Tables");
});

test("EC-A11-09 the toolbar is one tab stop before the content; the content claims no landmark", async ({
  page,
}) => {
  await open(page);
  const toolbar = page.locator(".pg-doc [role=toolbar]").first();
  await expect(toolbar).toBeVisible();
  // Roving tabindex: exactly one button is in the tab order, so no "skip toolbar" link is needed.
  const stops = await toolbar.locator("button[tabindex='0'], button:not([tabindex])").count();
  expect(stops).toBe(1);
  // First Tab from before the editor lands in the toolbar, the second leaves it for the content.
  await page.getByLabel("Language").focus(); // the last control before the editor in the playground
  await page.keyboard.press("Tab");
  const first = await page.evaluate(
    () => document.activeElement?.closest("[role=toolbar]") !== null,
  );
  expect(first).toBe(true);
  // Content makes no `main`/`region` claim: the host decides the page structure.
  expect(await surface(page).evaluate((el) => el.closest("main, [role=main]") !== null)).toBe(
    (await page.locator("main").count()) > 0,
  );
  await expect(page.locator(".pg-doc .muharrir-editor [role=main]")).toHaveCount(0);
});

test("EC-A11-03 blocks can be moved without a pointer: shortcut, block menu, with an announcement", async ({
  page,
}) => {
  await open(page);
  const order = (): Promise<string[]> =>
    page.evaluate(() => {
      const out: string[] = [];
      window.__muharrir?.["doc"]?.tiptap.state.doc.forEach((n) => {
        if (n.textContent) out.push(n.textContent);
      });
      return out;
    });
  const before = await order();
  const firstHeading = before[0];
  await surface(page).locator("h1").first().click();
  await page.keyboard.press("ControlOrMeta+Shift+ArrowDown");
  const after = await order();
  expect(after[0]).not.toBe(firstHeading);
  expect(after[1]).toBe(firstHeading);
  await expect(live(page)).toContainText(/Moved/);
  await page.keyboard.press("ControlOrMeta+Shift+ArrowUp");
  expect((await order())[0]).toBe(firstHeading);
});

test("EC-A11-06 reduced motion and forced colors: no animation on the surfaces, borders stay visible", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce", forcedColors: "active" });
  await open(page);
  await surface(page).locator("p").first().click();
  await page.keyboard.press("ControlOrMeta+a");
  const bubble = page.locator(".muharrir-bubble").first();
  await expect(bubble).toBeVisible();
  const style = await bubble.evaluate((el) => {
    const s = getComputedStyle(el);
    return { animation: s.animationName, duration: s.animationDuration, border: s.borderTopStyle };
  });
  // Reduced motion shortens every animation to 0.01 ms (so `animationend` still fires).
  const seconds = Number.parseFloat(style.duration);
  expect(style.animation === "none" || seconds <= 0.001).toBe(true);
  expect(style.border).not.toBe("none"); // forced colors: the surface keeps an outline of its own
});

test("EC-A11-06 text spacing (WCAG 1.4.12) and 400 % zoom: nothing is clipped, the page does not scroll sideways", async ({
  page,
}) => {
  await open(page);
  // WCAG 1.4.12 minimums, applied by the user's stylesheet.
  await page.addStyleTag({
    content:
      "*{line-height:1.5 !important;letter-spacing:.12em !important;word-spacing:.16em !important} p{margin-bottom:2em !important}",
  });
  const clipped = await page.evaluate(
    () =>
      [
        ...document.querySelectorAll(
          ".pg-doc .muharrir-prose p, .pg-doc .muharrir-prose h1, .pg-doc .muharrir-prose h2",
        ),
      ].filter((el) => el.scrollWidth > el.clientWidth + 1).length,
  );
  expect(clipped).toBe(0);
  // 400 % zoom of a 1280 px window is a 320 px layout viewport.
  await page.setViewportSize({ width: 320, height: 256 });
  await page.reload();
  await expect(surface(page)).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
});

test("EC-A11-10 the editing surface announces its language and direction; switching locale switches both", async ({
  page,
}) => {
  await open(page);
  await expect(surface(page)).toHaveAttribute("lang", "en");
  await expect(surface(page)).toHaveAttribute("dir", "ltr");
  await page.getByLabel("Language").selectOption("ar");
  await expect(surface(page)).toHaveAttribute("lang", "ar");
  await expect(surface(page)).toHaveAttribute("dir", "rtl");
});

test("EC-A11-04 the alternative-text field of an image is a real input that returns to the image on Esc", async ({
  page,
}) => {
  await open(page, "?media");
  // A real image (blob URL from a canvas): the node view renders an <img> only for sources it can use.
  const png = await page.evaluate(
    () =>
      new Promise<string>((resolve) => {
        const c = document.createElement("canvas");
        c.width = 40;
        c.height = 24;
        c.getContext("2d")?.fillRect(0, 0, 40, 24);
        c.toBlob((b) => resolve(URL.createObjectURL(b as Blob)));
      }),
  );
  await setDoc(page, {
    type: "doc",
    content: [{ type: "image", attrs: { src: png, alt: "" } }, { type: "paragraph" }],
  });
  await surface(page).locator("figure.muharrir-image img").click();
  await page.getByRole("button", { name: "Alternative text" }).click();
  const alt = page.getByRole("textbox", { name: "Alternative text" });
  await expect(alt).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(alt).toHaveCount(0);
  // Focus is back in the document and the image is still the selection.
  await expect(surface(page)).toBeFocused();
  const results = await new AxeBuilder({ page })
    .include(".pg-doc")
    .disableRules(["region"])
    .analyze();
  expect(results.violations.map((v) => v.id)).toEqual([]);
});

test("EC-A11-02 typing does not spam the live regions: they are debounced, and identical messages are not repeated", async ({
  page,
}) => {
  await open(page);
  await surface(page).locator("p").first().click();
  await page.keyboard.press("End");
  await page.evaluate(() => {
    const w = window as unknown as { __live: number };
    w.__live = 0;
    const observer = new MutationObserver((list) => {
      w.__live += list.length;
    });
    for (const el of document.querySelectorAll("[role=status][aria-live=polite]"))
      observer.observe(el, { childList: true, characterData: true, subtree: true });
  });
  await page.keyboard.type("the quick brown fox jumps over the lazy dog", { delay: 15 });
  await page.waitForTimeout(1200);
  const mutations = await page.evaluate(() => (window as unknown as { __live: number }).__live);
  // 43 keystrokes: a region updated per key would report 43+; debounced it settles in a handful of updates.
  expect(mutations).toBeLessThanOrEqual(8);
});
