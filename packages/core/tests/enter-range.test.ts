// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { build, createEditor, type JSONObject, type MuharrirEditor } from "../src/index.ts";

const T = build.text;
const item = (text: string, type = "listItem"): JSONObject => ({
  type,
  ...(type === "taskItem" ? { attrs: { checked: true } } : {}),
  content: [text ? build.p(T(text)) : build.p()],
});
const list = (...items: JSONObject[]): JSONObject => ({ type: "bulletList", content: items });

const open: MuharrirEditor[] = [];
/** The real key path (`keyboardShortcut` maps the steps of a transaction twice and can lose the second). */
const enter = (e: MuharrirEditor): boolean =>
  e.tiptap.view.someProp("handleKeyDown", (f) =>
    f(e.tiptap.view, new KeyboardEvent("keydown", { key: "Enter", cancelable: true })),
  ) === true;
function mk(...blocks: JSONObject[]): MuharrirEditor {
  const el = document.createElement("div");
  document.body.append(el);
  const e = createEditor({ preset: "blocks", content: build.doc(...blocks) });
  e.mount(el);
  open.push(e);
  return e;
}
afterEach(() => {
  for (const e of open.splice(0)) e.destroy();
  document.body.replaceChildren();
});

/** The document as `type:text` lines, items indented under their list. */
const lines = (e: MuharrirEditor): string[] => {
  const out: string[] = [];
  e.tiptap.state.doc.descendants((node, _pos, parent) => {
    if (node.isTextblock) out.push(`${parent?.type.name}:${node.textContent}`);
  });
  return out;
};
/** Select from after `a` to before `b`, wherever they are in the text, and press Enter. */
function enterOver(e: MuharrirEditor, a: string, b: string): void {
  let from = -1;
  let to = -1;
  e.tiptap.state.doc.descendants((node, pos) => {
    if (!node.isText) return;
    const at = node.text?.indexOf(a) ?? -1;
    const end = node.text?.indexOf(b) ?? -1;
    if (at >= 0 && from < 0) from = pos + at + a.length;
    if (end >= 0) to = pos + end;
  });
  e.tiptap.commands.setTextSelection({ from, to });
  enter(e);
  e.tiptap.state.doc.check();
}

describe("EC-LST-14 Enter over a selection that starts in a list item", () => {
  it("deletes it and starts a new item, whatever block the selection ends in", () => {
    const e = mk(list(item("one"), item("two")), build.p(T("three")));
    enterOver(e, "tw", "ree");
    expect(lines(e)).toEqual(["listItem:one", "listItem:tw", "listItem:ree"]);
    expect(e.tiptap.state.selection.$from.parentOffset).toBe(0);
    e.commands.undo();
    expect(lines(e)).toEqual(["listItem:one", "listItem:two", "doc:three"]);
  });

  it("between two items leaves two items, and a new task is not done", () => {
    const e = mk({ type: "taskList", content: [item("one", "taskItem"), item("two", "taskItem")] });
    enterOver(e, "o", "wo");
    expect(lines(e)).toEqual(["taskItem:o", "taskItem:wo"]);
    const tasks = e.tiptap.state.doc.firstChild;
    expect([tasks?.child(0), tasks?.child(1)].map((t) => t?.attrs["checked"])).toEqual([
      true,
      false,
    ]);
  });

  it("over the start of an item leaves an empty item above what is left", () => {
    const e = mk(list(item("one"), item("two")));
    e.tiptap.commands.setTextSelection({ from: 3, to: 11 });
    enter(e);
    expect(lines(e)).toEqual(["listItem:", "listItem:wo"]);
  });

  it("never throws, keeps the text outside the selection and leaves a valid document", () => {
    const make = () =>
      mk(list(item("ab"), item("")), build.p(T("cd")), build.p(), list(item("")), build.p());
    const size = make().tiptap.state.doc.content.size;
    const e = make();
    const start = e.getJSON();
    for (let from = 1; from < size; from++)
      for (let to = from + 1; to < size; to++) {
        e.setContent(start);
        const kept = (at: number, end: number) => e.tiptap.state.doc.textBetween(at, end, "", "");
        e.tiptap.commands.setTextSelection({ from, to });
        const { from: a, to: b, $from, $to } = e.tiptap.state.selection;
        if (!$from.parent.isTextblock || !$to.parent.isTextblock) continue; // not one a user can make
        const text = kept(0, a) + kept(b, size);
        expect(() => enter(e), `${from}-${to}`).not.toThrow();
        e.tiptap.state.doc.check();
        expect(e.tiptap.state.doc.textContent, `${from}-${to}`).toBe(text);
        expect(e.tiptap.state.selection.empty).toBe(true);
      }
  });
});
