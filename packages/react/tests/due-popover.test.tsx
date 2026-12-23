import { build, type MuharrirEditor } from "@muharrir/core";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Editor } from "../src/index.ts";

const NOW = new Date(2026, 11, 5, 9, 0); // Saturday

async function mount(locale?: "ar", due: Record<string, unknown> = {}): Promise<MuharrirEditor> {
  let editor: MuharrirEditor | undefined;
  render(
    <Editor
      preset="blocks"
      {...(locale ? { locale } : {})}
      content={build.doc(build.tasks([false]), build.p())}
      features={{ due: { now: () => NOW, ...due } } as never} // as-ok: the due feature is off the preset
      onReady={(e) => (editor = e)}
    />,
  );
  await screen.findByRole("textbox");
  await waitFor(() => expect(editor).toBeDefined());
  if (!editor) throw new Error("no editor");
  return editor;
}
const type = (e: MuharrirEditor, text: string): void => {
  act(() => {
    for (const ch of text) e.tiptap.view.dispatch(e.tiptap.state.tr.insertText(ch));
  });
};
const press = (e: MuharrirEditor, key: string): void => {
  act(() => {
    e.tiptap.view.dom.dispatchEvent(
      new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
    );
  });
};
const chip = (e: MuharrirEditor): { text: string; date: string } | null => {
  let out: { text: string; date: string } | null = null;
  e.tiptap.state.doc.descendants((n) => {
    const m = n.marks.find((x) => x.type.name === "due");
    if (!out && n.isText && m) out = { text: n.text ?? "", date: String(m.attrs["date"]) };
    return out === null;
  });
  return out;
};

describe("EC-DUE-24 · the @ menu previews what the words mean, then offers quick picks", () => {
  it("EC-DUE-24 @tue 5pm previews Tuesday at 5 PM first; Enter picks it", async () => {
    const e = await mount();
    act(() => e.tiptap.commands.setTextSelection(3));
    type(e, "Gym @tue 5pm");
    const list = await screen.findByRole("listbox");
    await waitFor(() =>
      expect(within(list).getAllByRole("option")[0]?.textContent).toContain("Tuesday"),
    );
    expect(within(list).getAllByRole("option")[0]?.textContent).toMatch(/Dec 8.*5:00/u);
    press(e, "Enter");
    expect(chip(e)).toEqual({ text: "@tue 5pm", date: "2026-12-08T17:00" });
  });

  it("EC-DUE-24 Arabic: @بكرا previews tomorrow, and a lone @ offers today and tomorrow", async () => {
    const e = await mount("ar");
    act(() => e.tiptap.commands.setTextSelection(3));
    type(e, "مهمة @");
    const list = await screen.findByRole("listbox");
    await waitFor(() =>
      expect(within(list).getAllByRole("option").length).toBeGreaterThanOrEqual(2),
    );
    expect(within(list).getAllByRole("option")[0]?.textContent).toContain("اليوم");
    type(e, "بكرا");
    await waitFor(() =>
      expect(within(list).getAllByRole("option")[0]?.textContent).toContain("غدا"),
    );
  });
});

describe("EC-DUE-18 · Escape in the @ menu leaves the words as text", () => {
  it("EC-DUE-18 after Escape, a space does not make a chip", async () => {
    const e = await mount();
    act(() => e.tiptap.commands.setTextSelection(3));
    type(e, "Essay @tomorrow");
    await screen.findByRole("listbox");
    press(e, "Escape");
    type(e, " ok");
    expect(chip(e)).toBeNull();
    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
  });
});

describe("EC-DUE-20 · a click on a chip opens its date popover", () => {
  const tiles = (dialog: HTMLElement): string[] =>
    [...dialog.querySelectorAll(".muharrir-due-pop__picks button")].map(
      (b) => `${b.textContent}${b.getAttribute("aria-pressed") === "true" ? " *" : ""}`,
    );
  it("EC-DUE-20 tiles: Today, Tomorrow, Weekend, Next week on four days, in place, with dates", async () => {
    // Saturday Dec 5, week from Sunday: Next week (Sunday) is Tomorrow, so it moves on a day to Monday and keeps its
    // place; the weekend is the next one; only the chip's day is pressed.
    const e = await mount();
    act(() => e.tiptap.commands.setTextSelection(3));
    type(e, "Essay @tomorrow ok");
    await waitFor(() => expect(chip(e)).not.toBeNull());
    const el = e.tiptap.view.dom.querySelector("time.muharrir-due");
    if (!el) throw new Error("no chip");
    fireEvent.click(el);
    const dialog = await screen.findByRole("dialog", { name: "Due date" });
    expect(tiles(dialog)).toEqual([
      "Today Sat, Dec 5",
      "Tomorrow Sun, Dec 6 *",
      "Weekend Sat, Dec 12",
      "Next week Mon, Dec 7",
    ]);
    fireEvent.click(within(dialog).getByRole("button", { name: /^Weekend/u }));
    expect(chip(e)?.date).toBe("2026-12-12");
  });

  it("EC-DUE-20 tiles in Arabic: a Friday weekend and a Saturday week", async () => {
    const e = await mount("ar", { weekStart: 6 });
    act(() => e.tiptap.commands.setTextSelection(3));
    type(e, "مقال @بكرة تم");
    await waitFor(() => expect(chip(e)).not.toBeNull());
    const el = e.tiptap.view.dom.querySelector("time.muharrir-due");
    if (!el) throw new Error("no chip");
    fireEvent.click(el);
    const dialog = await screen.findByRole("dialog", { name: "تاريخ الاستحقاق" });
    const days = [...dialog.querySelectorAll(".muharrir-due-pop__picks button")].map(
      (b) => b.querySelector(".muharrir-due-pop__pick-date")?.textContent ?? "",
    );
    // Saturday Dec 5 with a Saturday week: next week starts Dec 12; the Friday weekend is Dec 11.
    expect(tiles(dialog).map((x) => x.split(" ")[0])).toEqual(["اليوم", "غدا", "نهاية", "الأسبوع"]);
    expect(days.map((d) => d.replace(/\D/gu, ""))).toEqual(["5", "6", "11", "12"]);
  });

  it("EC-DUE-20 a day, a time and Remove rewrite the chip", async () => {
    const e = await mount();
    act(() => e.tiptap.commands.setTextSelection(3));
    type(e, "Essay @tomorrow ok");
    await waitFor(() => expect(chip(e)).not.toBeNull());
    const el = e.tiptap.view.dom.querySelector("time.muharrir-due");
    if (!el) throw new Error("no chip");
    fireEvent.click(el);
    const dialog = await screen.findByRole("dialog", { name: "Due date" });
    const day = within(dialog).getByRole("button", { name: /December 10, 2026/u });
    const pressed = within(dialog).getAllByRole("button", { pressed: true });
    expect(pressed.map((b) => b.getAttribute("data-day") ?? b.textContent)).toEqual([
      "2026-12-06",
      "Tomorrow Sun, Dec 6",
    ]);
    fireEvent.click(day);
    expect(chip(e)).toEqual({ text: "@2026-12-10", date: "2026-12-10" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const again = e.tiptap.view.dom.querySelector("time.muharrir-due");
    if (!again) throw new Error("no chip");
    fireEvent.click(again);
    const next = await screen.findByRole("dialog", { name: "Due date" });
    // A quick time, in the reader's clock.
    fireEvent.click(within(next).getByRole("button", { name: "9 AM" }));
    expect(chip(e)).toEqual({ text: "@2026-12-10 09:00", date: "2026-12-10T09:00" });
    expect(within(next).getByRole("button", { name: "9 AM" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    fireEvent.click(within(next).getByRole("button", { name: "No time" }));
    expect(chip(e)?.date).toBe("2026-12-10");
    // "No time" is a finished choice: the popover closes and focus goes back to the editor (EC-DUE-20).
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const third = e.tiptap.view.dom.querySelector("time.muharrir-due");
    if (!third) throw new Error("no chip");
    fireEvent.click(third);
    const last = await screen.findByRole("dialog", { name: "Due date" });
    fireEvent.click(within(last).getByRole("button", { name: "Remove date" }));
    expect(chip(e)).toBeNull();
    expect(e.getText()).toContain("Essay  ok");
  });

  it("EC-DUE-20 Arabic: the popover speaks Arabic", async () => {
    const e = await mount("ar");
    act(() => e.tiptap.commands.setTextSelection(3));
    type(e, "مقال @بكرة تم");
    await waitFor(() => expect(chip(e)).not.toBeNull());
    const el = e.tiptap.view.dom.querySelector("time.muharrir-due");
    if (!el) throw new Error("no chip");
    fireEvent.click(el);
    const dialog = await screen.findByRole("dialog", { name: "تاريخ الاستحقاق" });
    expect(within(dialog).getByRole("button", { name: "احذف التاريخ" })).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "الشهر السابق" })).toBeTruthy();
  });
});

describe("EC-DUE-20 · the popover's time field reads typed times like chips do", () => {
  const openPop = async (e: MuharrirEditor, name = "Due date"): Promise<HTMLElement> => {
    const el = e.tiptap.view.dom.querySelector("time.muharrir-due");
    if (!el) throw new Error("no chip");
    fireEvent.click(el);
    return screen.findByRole("dialog", { name });
  };
  const typeTime = (dialog: HTMLElement, label: string, text: string): HTMLInputElement => {
    const field = within(dialog).getByLabelText(label);
    if (!(field instanceof HTMLInputElement)) throw new Error("no field");
    fireEvent.change(field, { target: { value: text } });
    return field;
  };

  it("EC-DUE-20 5pm, 17:30 and a bare 9 apply on Enter; words that are not a time say what to try", async () => {
    const e = await mount();
    act(() => e.tiptap.commands.setTextSelection(3));
    type(e, "Essay @tomorrow ok");
    await waitFor(() => expect(chip(e)).not.toBeNull());
    let dialog = await openPop(e);
    expect(within(dialog).queryByRole("textbox", { name: "Time" })?.getAttribute("type")).toBe(
      "text",
    );
    let field = typeTime(dialog, "Time", "5pm");
    expect(dialog.textContent).toContain("5:00 PM");
    fireEvent.keyDown(field, { key: "Enter" });
    expect(chip(e)?.date).toBe("2026-12-06T17:00");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    dialog = await openPop(e);
    field = typeTime(dialog, "Time", "17:30");
    fireEvent.keyDown(field, { key: "Enter" });
    expect(chip(e)?.date).toBe("2026-12-06T17:30");
    dialog = await openPop(e);
    field = typeTime(dialog, "Time", "lunchish");
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(dialog.textContent).toContain("Try 5pm or 17:30");
    fireEvent.keyDown(field, { key: "Enter" });
    expect(chip(e)?.date).toBe("2026-12-06T17:30");
    field = typeTime(dialog, "Time", "9");
    fireEvent.keyDown(field, { key: "Enter" });
    expect(chip(e)?.date).toMatch(/^2026-12-06T(?:09|21):00$/u);
  });

  it("EC-DUE-20 Arabic: ٥م and الساعة ٥ read as five in the evening; quick times are in Arabic", async () => {
    const e = await mount("ar", { dateLocale: "ar-u-nu-arab" });
    act(() => e.tiptap.commands.setTextSelection(3));
    type(e, "مقال @بكرة تم");
    await waitFor(() => expect(chip(e)).not.toBeNull());
    const dialog = await openPop(e, "تاريخ الاستحقاق");
    expect(within(dialog).getByRole("button", { name: "٥ م" })).toBeTruthy();
    const field = typeTime(dialog, "الوقت", "٥م");
    fireEvent.keyDown(field, { key: "Enter" });
    expect(chip(e)?.date).toBe("2026-12-06T17:00");
    const again = await openPop(e, "تاريخ الاستحقاق");
    fireEvent.keyDown(typeTime(again, "الوقت", "الساعة ٨"), { key: "Enter" });
    expect(chip(e)?.date).toMatch(/^2026-12-06T(?:08|20):00$/u);
  });

  it("EC-DUE-20 the month starts on the reader's first day of the week", async () => {
    const e = await mount(undefined, { weekStart: 6 });
    act(() => e.tiptap.commands.setTextSelection(3));
    type(e, "Essay @tomorrow ok");
    await waitFor(() => expect(chip(e)).not.toBeNull());
    const dialog = await openPop(e);
    // December 2026 starts on a Tuesday: a Saturday week shows Nov 28 first.
    expect(dialog.querySelector("[data-day]")?.getAttribute("data-day")).toBe("2026-11-28");
  });
});
