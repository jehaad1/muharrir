import { build, type MuharrirEditor } from "@muharrir/core";
import { act, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Editor } from "../src/index.ts";

const NOW = new Date(2026, 11, 5, 9, 0);

async function mount(locale?: "ar"): Promise<MuharrirEditor> {
  let editor: MuharrirEditor | undefined;
  render(
    <Editor
      preset="blocks"
      {...(locale ? { locale } : {})}
      content={build.doc(build.tasks([false]), build.p())}
      features={{ due: { now: () => NOW } } as never} // as-ok: the due feature is off the preset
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
const items = (e: MuharrirEditor): string[] => {
  const out: string[] = [];
  e.tiptap.state.doc.descendants((n) => {
    if (n.type.name === "taskItem") out.push(n.textContent);
    return true;
  });
  return out;
};
/** Enter at the editor surface, as a keyboard sends it (the menu listens on the document in the capture phase). */
const enter = (e: MuharrirEditor): KeyboardEvent => {
  const ev = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
  act(() => {
    e.tiptap.view.dom.dispatchEvent(ev);
  });
  return ev;
};
const dueChips = (e: MuharrirEditor): number =>
  e.tiptap.view.dom.querySelectorAll("time.muharrir-due").length;

describe("EC-DUE-10 · Enter after a due chip is an ordinary Enter", () => {
  it("EC-DUE-10 the @ menu shows dates while typing, then @tomorrow and a space end it: Enter makes a new item", async () => {
    const e = await mount();
    act(() => e.tiptap.commands.setTextSelection(3));
    type(e, "Essay @tomorrow");
    expect(await screen.findByRole("listbox")).toBeTruthy();
    type(e, " ");
    await waitFor(() => expect(dueChips(e)).toBe(1)); // the scanner's chunk arrives, the chip is committed
    expect(e.trigger.current()).toBeNull();
    // Pressed at once, before the menu's render catches up: the key still belongs to the editor.
    const ev = enter(e);
    type(e, "Next");
    expect(items(e)).toEqual(["Essay @tomorrow ", "Next"]);
    expect(ev.defaultPrevented).toBe(true); // by the editor's own Enter, which split the item
    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
  });

  it("EC-DUE-10 Arabic @بكرة and a space end it too", async () => {
    const e = await mount("ar");
    act(() => e.tiptap.commands.setTextSelection(3));
    type(e, "مقال @بكرة ");
    await waitFor(() => expect(dueChips(e)).toBe(1));
    expect(e.trigger.current()).toBeNull();
    enter(e);
    expect(items(e)).toEqual(["مقال @بكرة ", ""]);
  });

  it("EC-DUE-10 while the words are not a chip yet, Enter picks the date from the menu", async () => {
    const e = await mount();
    act(() => e.tiptap.commands.setTextSelection(3));
    type(e, "Essay @tomorrow");
    await screen.findByRole("listbox");
    enter(e);
    expect(items(e)).toEqual(["Essay @tomorrow "]);
    expect(dueChips(e)).toBe(1);
  });

  it("EC-DUE-10 a space and Enter in one burst (before the menu re-renders) still make a new item", async () => {
    // The scanner chunk is here, so the space commits the chip in the same dispatch.
    await import("../../core/src/features/due/index.ts").then((m) => m.dueScan.load());
    const e = await mount();
    act(() => e.tiptap.commands.setTextSelection(3));
    type(e, "Essay @tomorrow");
    await screen.findByRole("listbox");
    // No act(): React has not re-rendered, so the menu's key listener is still attached when Enter arrives.
    e.tiptap.view.dispatch(e.tiptap.state.tr.insertText(" "));
    const ev = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    e.tiptap.view.dom.dispatchEvent(ev);
    expect(items(e)).toEqual(["Essay @tomorrow ", ""]);
    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
  });
});
