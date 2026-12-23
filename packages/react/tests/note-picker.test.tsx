import { build, createEditor, type MuharrirEditor } from "@muharrir/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { noteItems } from "../src/inline/note-items.ts";

const open: MuharrirEditor[] = [];
const mk = (): MuharrirEditor => {
  const el = document.createElement("div");
  document.body.append(el);
  const e = createEditor({
    preset: "blocks",
    content: build.doc(build.p()),
    features: { noteLink: true } as never,
  });
  e.mount(el);
  open.push(e);
  return e;
};
afterEach(() => {
  for (const e of open.splice(0)) e.destroy();
  document.body.replaceChildren();
});
const typeText = (e: MuharrirEditor, text: string): void => {
  for (const ch of text) e.tiptap.view.dispatch(e.tiptap.state.tr.insertText(ch));
};
const consumeWith = (e: MuharrirEditor) => (fn: () => void) => {
  e.trigger.consume();
  fn();
};

describe("EC-NLK-06 · the [[ picker's rows", () => {
  it("EC-NLK-06 lists the notes, then New note unless one has exactly that title", () => {
    const e = mk();
    const dir = { search: vi.fn(), create: vi.fn() };
    const found = [{ id: "n1", title: "Cell biology", hint: "Biology" }];
    const rows = noteItems(e, dir, "cell", { notes: found, settled: true }, consumeWith(e));
    expect(rows.map((r) => [r.drawn, r.label])).toEqual([
      ["note", "Cell biology"],
      ["new", "New note “cell”"],
    ]);
    expect(
      noteItems(e, dir, "CELL BIOLOGY", { notes: found, settled: true }, consumeWith(e)).map(
        (r) => r.drawn,
      ),
    ).toEqual(["note"]);
    // Before the answer for this query arrives, Enter must not make a note.
    expect(noteItems(e, dir, "cell", { notes: [], settled: false }, consumeWith(e))).toEqual([]);
    expect(
      noteItems(e, { search: dir.search }, "x", { notes: [], settled: true }, consumeWith(e)),
    ).toEqual([]);
  });

  it("EC-NLK-06 a pick replaces the typed [[query with the chip; New note links the note it made", async () => {
    const e = mk();
    typeText(e, "see [[cell");
    expect(e.trigger.current()?.query).toBe("[cell");
    const dir = { search: vi.fn(), create: vi.fn(async (title: string) => ({ id: "n2", title })) };
    noteItems(
      e,
      dir,
      "cell",
      { notes: [{ id: "n1", title: "Cell biology" }], settled: true },
      consumeWith(e),
    )[0]?.run();
    expect(e.getText()).toBe("see Cell biology ");
    typeText(e, "[[Mitosis");
    noteItems(e, dir, "Mitosis", { notes: [], settled: true }, consumeWith(e))[0]?.run();
    await vi.waitFor(() => expect(e.getText()).toBe("see Cell biology Mitosis "));
    expect(dir.create).toHaveBeenCalledWith("Mitosis");
  });
});
