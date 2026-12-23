// @vitest-environment jsdom
import { press } from "@muharrir/testing";
import { describe, expect, it } from "vitest";
import { createEditor, type MuharrirEditor } from "../src/index.ts";
import { GapCursor } from "../src/kernel/index.ts";

const para = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });
const taskList = {
  type: "taskList",
  content: [{ type: "taskItem", content: [para("alpha")] }],
};

function open() {
  const el = document.createElement("div");
  document.body.append(el);
  const e = createEditor({
    preset: "blocks",
    content: { type: "doc", content: [taskList, { type: "divider" }, para("after")] },
  });
  e.mount(el);
  return e;
}

/** The gap right after the divider (task list = 11 positions, divider = 1). */
const AFTER_DIVIDER = 12;

function gapAt(e: MuharrirEditor, pos: number): void {
  const { state, view } = e.tiptap;
  view.dispatch(state.tr.setSelection(new GapCursor(state.doc.resolve(pos))));
}

describe("EC-SEL-03 · Backspace/Delete at a gap cursor", () => {
  it("Backspace at a gap after an atom block selects it first, a second press deletes it (no crash beside a list)", () => {
    const e = open();
    gapAt(e, AFTER_DIVIDER);
    expect(e.tiptap.state.selection.toJSON()).toMatchObject({ type: "gapcursor" });
    expect(() => press(e, "Backspace")).not.toThrow();
    expect(e.tiptap.state.selection.toJSON()).toMatchObject({ type: "node" });
    expect(JSON.stringify(e.getJSON())).toContain("divider");
    press(e, "Backspace");
    expect(JSON.stringify(e.getJSON())).not.toContain("divider");
    expect(e.getText()).toContain("after");
    e.destroy();
  });

  it("Delete at a gap before an atom block selects it, never throws", () => {
    const e = open();
    gapAt(e, AFTER_DIVIDER - 1); // gap before the divider, right after the list
    expect(() => press(e, "Delete")).not.toThrow();
    expect(e.tiptap.state.doc.check()).toBeUndefined();
    expect(e.getText()).toContain("alpha");
    e.destroy();
  });
});
