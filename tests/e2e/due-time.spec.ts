import { expect, type Locator, type Page, test } from "@playwright/test";

/**
 * EC-DUE-20: the date popover's time field. Focus selects the whole value (by click or by Tab), so typing replaces it
 * instead of landing in the middle of "5:30 PM"; and "No time" hands focus back to the editor, right after the chip,
 * the way Escape does.
 */

const shots = ".screenshots/due-time";
type Lang = "en" | "ar";

async function openPopover(page: Page, lang: Lang): Promise<{ field: Locator; chip: Locator }> {
  await page.setViewportSize({ width: 1000, height: 700 });
  await page.goto("/?due");
  if (lang === "ar") await page.getByLabel("Language").selectOption("ar");
  const chip = page.locator(".muharrir-due").first();
  await expect(chip).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await chip.click();
  await expect(page.locator(".muharrir-due-pop")).toBeVisible();
  return { field: page.locator(".muharrir-due-pop__time-field"), chip };
}

const selection = (field: Locator): Promise<[number | null, number | null, number]> =>
  field.evaluate((el) =>
    el instanceof HTMLInputElement
      ? [el.selectionStart, el.selectionEnd, el.value.length]
      : [0, 0, 0],
  );

/** End position of the due chip and the editor's caret, read from the document itself. */
const positions = (
  page: Page,
): Promise<{ chipEnd: number; from: number; to: number; focused: boolean }> =>
  page.evaluate(() => {
    const ed = window.__muharrir?.["doc"];
    if (!ed) throw new Error("no editor");
    let chipEnd = -1;
    ed.tiptap.state.doc.descendants((n, pos) => {
      if (n.isText && n.marks.some((m) => m.type.name === "due")) chipEnd = pos + n.nodeSize;
      return true;
    });
    const sel = ed.tiptap.state.selection;
    return {
      chipEnd,
      from: sel.from,
      to: sel.to,
      focused: ed.tiptap.view.dom.contains(document.activeElement),
    };
  });

/** What the first due chip shows: its drawn label when it has one, else its text. Never read from the date attribute. */
const shown = (page: Page): Promise<string> =>
  page
    .locator(".muharrir-due")
    .first()
    .evaluate(
      (el) => el.querySelector("[data-label]")?.getAttribute("data-label") ?? el.textContent ?? "",
    );

for (const lang of ["en", "ar"] as const) {
  test(`EC-DUE-21 the chip reads as words, never a raw date (${lang}): after No time, a time, and clearing it`, async ({
    page,
  }) => {
    const { field } = await openPopover(page, lang);
    // Typed words stay as typed until the popover rewrites the chip.
    expect(await shown(page)).toMatch(/tomorrow/i);
    const tomorrow = lang === "en" ? "Tomorrow" : "غدا";
    const raw = /\d{4}-\d{2}-\d{2}/;
    await page.locator(".muharrir-due-pop__pick[data-clear]").click();
    expect(await shown(page)).toBe(tomorrow);
    expect(await shown(page)).not.toMatch(raw);
    // The label is what is drawn, not only an attribute: the words themselves are hidden behind it.
    const drawn = await page
      .locator(".muharrir-due__words")
      .first()
      .evaluate((el) => getComputedStyle(el, "::before").content);
    expect(drawn).toContain(tomorrow);
    await page.screenshot({ path: `${shots}/due-label-${lang}-light-1000-1-no-time.png` });

    await page.locator(".muharrir-due").first().click();
    await expect(page.locator(".muharrir-due-pop")).toBeVisible();
    await field.fill("9:15");
    await page.keyboard.press("Enter");
    await expect(page.locator(".muharrir-due-pop")).toHaveCount(0);
    const withTime = await shown(page);
    expect(withTime.startsWith(tomorrow)).toBe(true);
    expect(withTime).toMatch(/[9٩]:[1١][5٥]/);
    expect(withTime).not.toMatch(raw);
    await page.screenshot({ path: `${shots}/due-label-${lang}-light-1000-2-time.png` });

    await page.locator(".muharrir-due").first().click();
    await expect(page.locator(".muharrir-due-pop")).toBeVisible();
    await page.locator(".muharrir-due-pop__pick[data-clear]").click();
    expect(await shown(page)).toBe(tomorrow);

    // A day further out reads as its date, not as ISO.
    await page.locator(".muharrir-due").first().click();
    await page
      .locator(".muharrir-due-pop__day", { hasText: /^12$|^١٢$/ })
      .first()
      .click();
    const far = await shown(page);
    expect(far).not.toMatch(raw);
    expect(far).toMatch(/12|١٢/);
  });

  test(`EC-DUE-20 time field (${lang}): a click selects the whole time, so typing replaces it`, async ({
    page,
  }) => {
    const { field } = await openPopover(page, lang);
    const shown = await field.inputValue();
    expect(shown.length).toBeGreaterThan(3);
    await field.click();
    expect(await selection(field)).toEqual([0, shown.length, shown.length]);
    await page.screenshot({ path: `${shots}/due-time-${lang}-light-1000-1-click-selects.png` });
    await page.keyboard.type("25:99");
    expect(await field.inputValue()).toBe("25:99");
    // Typing a good time still reads and applies.
    await field.fill("");
    await page.keyboard.type("9:15");
    await page.keyboard.press("Enter");
    await expect(page.locator(".muharrir-due-pop")).toHaveCount(0);
    await expect(page.locator(".muharrir-due").first()).toContainText(
      lang === "en" ? "9:15" : "9:15",
    );
  });

  test(`EC-DUE-20 time field (${lang}): Tab into it selects the whole time too`, async ({
    page,
  }) => {
    const { field } = await openPopover(page, lang);
    const shown = await field.inputValue();
    // Walk the popover's buttons with Tab until the field is focused (no mouse involved).
    for (let i = 0; i < 80 && !(await field.evaluate((el) => el === document.activeElement)); i++)
      await page.keyboard.press("Tab");
    await expect(field).toBeFocused();
    expect(await selection(field)).toEqual([0, shown.length, shown.length]);
    await page.keyboard.type("25:99");
    expect(await field.inputValue()).toBe("25:99");
  });

  test(`EC-DUE-20 "No time" (${lang}) returns focus to the editor, right after the chip, like Escape`, async ({
    page,
  }) => {
    const { field } = await openPopover(page, lang);
    // What Escape does: the popover closes and the caret sits after the chip, in the editor.
    await page.keyboard.press("Escape");
    await expect(page.locator(".muharrir-due-pop")).toHaveCount(0);
    const esc = await positions(page);
    expect(esc.focused).toBe(true);
    expect(esc.from).toBe(esc.chipEnd);

    await openPopover(page, lang);
    expect(await field.inputValue()).not.toBe("");
    await page.locator(".muharrir-due-pop__pick[data-clear]").click();
    const now = await positions(page);
    expect(now.focused, "the editor holds focus, not the page body").toBe(true);
    expect(now.from).toBe(now.to);
    expect(now.from).toBe(now.chipEnd);
    await expect(page.locator(".muharrir-due").first()).not.toContainText(/\d:\d\d/);
    await page.screenshot({ path: `${shots}/due-time-${lang}-light-1000-2-no-time.png` });
  });
}

test("EC-DUE-20 the calendar's today is the host's day, not this device's", async ({ page }) => {
  await openPopover(page, "en");
  const today = page.locator(".muharrir-due-pop__day[data-today]");
  await expect(today).toHaveCount(1);
  const pick = page.locator(".muharrir-due-pop__pick").first(); // "Today", with its date in words
  await expect(pick).toContainText("Today");
  const day = (await today.textContent())?.trim() ?? "";
  await expect(pick.locator(".muharrir-due-pop__pick-date")).toHaveText(new RegExp(`\\b${day}$`));
});
