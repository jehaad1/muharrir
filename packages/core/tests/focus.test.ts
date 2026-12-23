// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { build, createEditor, type MuharrirEditor } from "../src/index.ts";

let editor: MuharrirEditor | undefined;
afterEach(() => {
  editor?.destroy();
  editor = undefined;
  document.body.replaceChildren();
});

function open(): { e: MuharrirEditor; field: HTMLInputElement } {
  const el = document.createElement("div");
  const field = document.createElement("input");
  document.body.append(el, field);
  const e = createEditor({
    preset: "blocks",
    content: build.doc(build.p(build.text("first")), build.p(build.text("last"))),
  });
  e.mount(el);
  editor = e;
  return { e, field };
}
const frames = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 60));

describe("EC-SEL-18 · editor.focus()", () => {
  it("has the focus at once, at the place asked for", () => {
    const { e, field } = open();
    field.focus();
    e.focus("end");
    expect(e.tiptap.view.hasFocus()).toBe(true);
    const end = e.selection.get();
    expect(end.from).toBe(e.tiptap.state.doc.content.size - 1);
    field.focus();
    e.focus();
    expect(e.tiptap.view.hasFocus()).toBe(true);
    expect(e.selection.get().from).toBe(end.from); // no argument keeps the selection
    e.focus("start");
    expect(e.selection.get().from).toBe(1);
  });

  it("does not take the focus back from what got it right after (a dialog the host opens)", async () => {
    for (const where of ["end", "start", undefined] as const) {
      const { e, field } = open();
      e.focus(where);
      field.focus();
      await frames();
      expect(document.activeElement).toBe(field);
      e.destroy();
    }
  });
});
