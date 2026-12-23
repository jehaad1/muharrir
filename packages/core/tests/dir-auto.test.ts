// @vitest-environment jsdom
import fc from "fast-check";
import { afterEach, describe, expect, it } from "vitest";
import { directionMarks } from "../src/features/block-attrs/dir-auto-marks.ts";
import { build, createEditor, type JSONObject, type MuharrirEditor } from "../src/index.ts";
import type { DecorationSet, ProseNode } from "../src/kernel/index.ts";

const T = build.text;
const open: MuharrirEditor[] = [];
/** The real key path (`keyboardShortcut` maps the steps of a transaction twice and can lose the second). */
const enter = (e: MuharrirEditor): boolean =>
  e.tiptap.view.someProp("handleKeyDown", (f) =>
    f(e.tiptap.view, new KeyboardEvent("keydown", { key: "Enter", cancelable: true })),
  ) === true;
/** The marks are read by a chunk fetched on mount: let it arrive before the caret is moved. */
async function mk(blocks: JSONObject[]): Promise<MuharrirEditor> {
  await import("../src/features/block-attrs/dir-auto-marks.ts");
  const el = document.createElement("div");
  document.body.append(el);
  const e = createEditor({ preset: "blocks", content: build.doc(...blocks) });
  e.mount(el);
  open.push(e);
  await new Promise((resolve) => setTimeout(resolve, 0));
  return e;
}
afterEach(() => {
  for (const e of open.splice(0)) e.destroy();
  document.body.replaceChildren();
});
/** What each top-level block of the editor DOM says, `null` for none. */
const flows = (e: MuharrirEditor): (string | null)[] =>
  [...e.tiptap.view.dom.children].map((c) => c.getAttribute("data-auto-dir"));
const caret = (e: MuharrirEditor, pos: number): void => {
  e.tiptap.commands.setTextSelection(pos);
};

describe("EC-BID-04 data-auto-dir on the text block the caret is in (editor DOM only)", () => {
  it("says how the block under the caret reads, never in the JSON, the HTML or as a dir attribute", async () => {
    const e = await mk([
      build.p(T("مرحبا")),
      build.h(2, T("abc")),
      { type: "paragraph", attrs: { dir: "rtl" }, content: [T("own")] },
      build.p(T("123 ...")),
      build.p(),
    ]);
    // A line with no letter yet follows the block before it, caret in it or not.
    caret(e, 2);
    expect(flows(e)).toEqual(["rtl", null, null, "rtl", null]);
    caret(e, 9); // the heading
    expect(flows(e)).toEqual([null, "ltr", null, "rtl", null]);
    // An own `dir` needs no mark.
    caret(e, 14);
    expect(flows(e)).toEqual([null, null, null, "rtl", null]);
    caret(e, 22);
    expect(flows(e)).toEqual([null, null, null, "rtl", null]);
    // An empty line follows it too, but only shows (a caret, a hint) while the caret is in it.
    caret(e, 28);
    expect(flows(e)).toEqual([null, null, null, "rtl", "rtl"]);
    for (const child of e.tiptap.view.dom.children)
      expect(child.hasAttribute("dir")).toBe(child.textContent === "own");
    expect(JSON.stringify(e.getJSON())).not.toContain("auto");
    expect(e.getHTML()).not.toContain("auto-dir");
    expect(e.getHTML()).not.toContain('dir="auto"');
  });

  it("follows the caret and the edits: first letter typed, a split, a join and a dir set or cleared", async () => {
    const e = await mk([build.p(), build.p(T("one")), build.p(T("two"))]);
    caret(e, 1);
    expect(flows(e)).toEqual([null, null, null]);
    // The first strong letter typed into the empty block gives it a way.
    e.tiptap.commands.insertContent("س");
    expect(flows(e)).toEqual(["rtl", null, null]);
    caret(e, 5); // o|ne
    e.tiptap.commands.splitBlock();
    expect(flows(e)).toEqual([null, null, "ltr", null]);
    e.tiptap.commands.joinBackward();
    expect(flows(e)).toEqual([null, "ltr", null]);
    // An explicit direction replaces it, and clearing it brings it back.
    caret(e, 5);
    e.tiptap.commands.updateAttributes("paragraph", { dir: "rtl" });
    expect(flows(e)).toEqual([null, null, null]);
    e.tiptap.commands.updateAttributes("paragraph", { dir: null });
    expect(flows(e)).toEqual([null, "ltr", null]);
  });

  it("marks the block of the moving end of a range and only that", async () => {
    const e = await mk([build.p(T("abc")), build.p(T("مرحبا")), build.p(T("دعاء"))]);
    e.tiptap.commands.setTextSelection({ from: 2, to: 14 });
    expect(flows(e)).toEqual([null, null, "rtl"]);
    e.tiptap.commands.setTextSelection({ from: 14, to: 2 });
    expect(flows(e)).toEqual(["ltr", null, null]);
  });

  it("does not turn a block into one with an explicit dir when it is saved and loaded again", async () => {
    const e = await mk([build.p(T("مرحبا"))]);
    caret(e, 2);
    const again = await mk([]);
    again.setContent(build.doc(...((e.getJSON()["content"] as JSONObject[]) ?? [])));
    expect(JSON.stringify(again.getJSON())).not.toContain('"dir"');
  });
});

const li = (...content: JSONObject[]): JSONObject => ({ type: "listItem", content });
const ul = (...content: JSONObject[]): JSONObject => ({ type: "bulletList", content });
/** Every mark in the editor DOM, as `tag:direction` with a `*` when all lines of the block take it. */
const marks = (e: MuharrirEditor): string[] =>
  [...e.tiptap.view.dom.querySelectorAll("[data-auto-dir]")].map(
    (el) =>
      `${el.tagName.toLowerCase()}:${el.getAttribute("data-auto-dir")}${el.hasAttribute("data-auto-lines") ? "*" : ""}`,
  );

describe("EC-BID-12 a block with no letters follows the text before it, else the page", () => {
  it("asks for nothing in a left-to-right page of Latin text", async () => {
    const e = await mk([
      build.p(T("abc")),
      build.p(T("123")),
      ul(li(build.p(T("one")))),
      build.p(),
    ]);
    caret(e, e.tiptap.state.doc.content.size - 1);
    expect(marks(e)).toEqual([]);
  });

  it("marks the lines of a right-to-left page and of a block with a direction of its own", async () => {
    const e = await mk([build.p(T("- 5")), build.p(T("abc")), build.p(T("(1)"))]);
    e.setContent({ ...e.getJSON(), attrs: { dir: "rtl" } } as JSONObject);
    caret(e, 2);
    expect(flows(e)).toEqual(["rtl", null, null]); // nothing before it: the page; after Latin text: Latin
    caret(e, 14);
    expect(flows(e)).toEqual(["rtl", null, "ltr"]);
  });

  it("follows the text through empty blocks, lists and code, but not from one table cell to the next", async () => {
    const cell = (...content: JSONObject[]): JSONObject => ({ type: "tableCell", content });
    const row = (...content: JSONObject[]): JSONObject => ({ type: "tableRow", content });
    const e = await mk([
      build.p(T("مرحبا")),
      build.p(),
      { type: "codeBlock", content: [T("let a")] },
      build.p(T("12")),
      { type: "table", content: [row(cell(build.p(T("abc"))), cell(build.p(T("34"))))] },
      build.p(T("56")),
    ]);
    expect(marks(e)).toEqual(["p:rtl", "p:rtl*", "p:rtl*"]);
    expect(flows(e)).toEqual(["rtl", null, null, "rtl", null, "rtl"]);
  });

  it("gives every line of a block its way when a line of it has no letter (Shift+Enter)", async () => {
    const br: JSONObject = { type: "hardBreak" };
    const e = await mk([
      build.p(T("abc")),
      { type: "paragraph", content: [T("مرحبا"), br, T("12")] },
      { type: "paragraph", content: [T("مرحبا"), br, T("abc"), br, T("12")] },
    ]);
    // The second block's lines disagree: each keeps its own way.
    expect(marks(e)).toEqual(["p:ltr", "p:rtl*"]);
  });

  it("marks what follows again when the text before it changes, and takes the mark off again", async () => {
    const e = await mk([build.p(), build.p(T("1")), build.p(), build.p(T("2")), build.p(T("a"))]);
    caret(e, 1);
    expect(flows(e)).toEqual([null, null, null, null, null]);
    e.tiptap.commands.insertContent("س");
    expect(flows(e)).toEqual(["rtl", "rtl", null, "rtl", null]);
    e.tiptap.commands.insertContentAt(1, "x");
    expect(flows(e)).toEqual(["ltr", null, null, null, null]);
    e.tiptap.commands.deleteRange({ from: 1, to: 2 });
    expect(flows(e)).toEqual(["rtl", "rtl", null, "rtl", null]);
    expect(JSON.stringify(e.getJSON())).not.toContain("dir");
    expect(e.getHTML()).not.toContain("auto-");
  });
});

describe("EC-BID-13 a list and its items read the way of their own text", () => {
  it("marks a list that reads against the page, and only the items that read against their list", async () => {
    const e = await mk([
      build.p(T("abc")),
      ul(li(build.p(T("واحد"))), li(build.p(T("two"))), li(build.p(T("3")))),
      ul(li(build.p(T("one"))), li(build.p(T("اثنان")), ul(li(build.p(T("ثلاثة")))))),
    ]);
    expect(marks(e)).toEqual(["p:ltr", "ul:rtl", "li:ltr", "li:ltr", "li:rtl"]);
  });

  it("reads a direction set on the list or on the item's text, and task lists the same way", async () => {
    const e = await mk([
      build.p(T("abc")),
      { type: "bulletList", attrs: { dir: "rtl" }, content: [li(build.p(T("واحد")))] },
      ul(li({ type: "paragraph", attrs: { dir: "rtl" }, content: [T("one")] })),
      {
        type: "taskList",
        content: [{ type: "taskItem", attrs: { checked: false }, content: [build.p(T("مهمة"))] }],
      },
    ]);
    expect(marks(e)).toEqual(["p:ltr", "ul:rtl", "ul:rtl"]);
  });
});

/** A set of marks in the words of {@link marks}. */
const describeMarks = (set: DecorationSet, doc: ProseNode): string[] =>
  set.find().map((deco) => {
    const attrs = (deco as unknown as { type: { attrs: Record<string, string> } }).type.attrs;
    const name = doc.nodeAt(deco.from)?.type.name ?? "";
    const tag = name.endsWith("List") ? "ul" : name.endsWith("Item") ? "li" : "p";
    return `${tag}:${attrs["data-auto-dir"]}${"data-auto-lines" in attrs ? "*" : ""}`;
  });

describe("EC-BID-12 marks after any edit", () => {
  const texts = ["", "12", "-", "abc", "مرحبا", "5 س", "7 x"];
  const block = fc.oneof(
    fc.constantFrom(...texts).map((s) => (s ? build.p(T(s)) : build.p())),
    fc
      .array(fc.constantFrom(...texts), { minLength: 1, maxLength: 3 })
      .map((s) => ul(...s.map((x) => li(x ? build.p(T(x)) : build.p())))),
  );
  const edit = fc.tuple(fc.nat(), fc.nat(), fc.constantFrom("del", "س", "x", "1", "split", "undo"));

  it("are the ones a fresh reading of the document gives", async () => {
    const e = await mk([]);
    await fc.assert(
      fc.asyncProperty(
        fc.array(block, { minLength: 1, maxLength: 7 }),
        fc.array(edit, { minLength: 1, maxLength: 8 }),
        async (blocks, edits) => {
          e.setContent(build.doc(...blocks));
          for (const [a, b, what] of edits) {
            const size = e.tiptap.state.doc.content.size;
            e.tiptap.commands.setTextSelection({ from: a % size, to: b % size });
            const { $from, $to } = e.tiptap.state.selection;
            if (!$from.parent.isTextblock || !$to.parent.isTextblock) continue; // not one a user can make
            if (what === "del") e.tiptap.commands.deleteSelection();
            else if (what === "split") enter(e);
            else if (what === "undo") e.commands.undo();
            else e.tiptap.commands.insertContent(what);
            const state = e.tiptap.state;
            const fresh = directionMarks(e.tiptap.view)(state);
            const seen = [...e.tiptap.view.dom.querySelectorAll("[data-auto-dir]")].length;
            expect(marks(e).sort()).toEqual(describeMarks(fresh, state.doc).sort());
            expect(seen).toBe(fresh.find().length);
          }
        },
      ),
    );
  });
});
