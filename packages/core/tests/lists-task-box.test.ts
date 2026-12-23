// @vitest-environment jsdom
import { Plugin } from "@tiptap/pm/state";
import { afterEach, describe, expect, it } from "vitest";
import { build, createEditor, type MuharrirEditor } from "../src/index.ts";

const open: MuharrirEditor[] = [];
afterEach(() => {
  for (const e of open.splice(0)) e.destroy();
  document.body.replaceChildren();
});

const make = (checked: boolean): { e: MuharrirEditor; box: HTMLInputElement } => {
  const e = createEditor({
    preset: "blocks",
    content: build.doc(
      build.node(
        "taskList",
        {},
        build.node("taskItem", { checked }, build.p(build.text("Buy milk"))),
      ),
    ),
  });
  const el = document.createElement("div");
  document.body.append(el);
  e.mount(el);
  open.push(e);
  const box = e.tiptap.view.dom.querySelector<HTMLInputElement>(
    'li[data-checked] input[type="checkbox"]',
  );
  if (!box) throw new Error("no checkbox");
  return { e, box };
};
const tick = (box: HTMLInputElement): void => {
  box.checked = !box.checked; // what a click does to the box before its change event
  box.dispatchEvent(new Event("change", { bubbles: true }));
};
const recorded = (e: MuharrirEditor): unknown =>
  e.tiptap.state.doc.firstChild?.firstChild?.attrs["checked"];

describe("EC-LST-13 a task's box always shows what the document says", () => {
  it("ticking records the tick and the box stays ticked", () => {
    const { e, box } = make(false);
    tick(box);
    expect(recorded(e)).toBe(true);
    expect(box.checked).toBe(true);
    expect(box.closest("li")?.getAttribute("data-checked")).toBe("true");
  });

  it("a tick the editor refuses puts the box back (no struck text beside an empty box, or the reverse)", () => {
    for (const start of [false, true]) {
      const { e, box } = make(start);
      e.tiptap.registerPlugin(new Plugin({ filterTransaction: (tr) => !tr.docChanged }));
      tick(box);
      expect(recorded(e)).toBe(start);
      expect(box.checked).toBe(start);
      expect(box.closest("li")?.getAttribute("data-checked")).toBe(String(start));
    }
  });
});
