// @vitest-environment jsdom
import { caretIn, outline, press, selectText, type as typeText, where } from "@muharrir/testing";
import { afterEach, describe, expect, it } from "vitest";
import { build, createEditor, type JSONObject, type MuharrirEditor } from "../src/index.ts";

const T = build.text;
const p = (s = ""): JSONObject => (s === "" ? build.p() : build.p(T(s)));
const open: MuharrirEditor[] = [];
function mk(
  blocks: JSONObject[],
  preset: "blocks" | "chat" | "inline" | "document" = "blocks",
): MuharrirEditor {
  const el = document.createElement("div");
  document.body.append(el);
  const e = createEditor({ preset, content: build.doc(...blocks) });
  e.mount(el);
  open.push(e);
  return e;
}
afterEach(() => {
  for (const e of open.splice(0)) e.destroy();
  document.body.replaceChildren();
});

describe("BH-KEY-P: paragraph & heading (docs/internals/behaviors.md §4.1)", () => {
  it("BH-KEY-P-1 Enter at end: new paragraph below, caret in it", () => {
    const e = mk([p("hello")]);
    caretIn(e, "hello");
    expect(press(e, "Enter")).toBe(true);
    expect(outline(e)).toBe('doc[p"hello" p""]');
    expect(where(e)).toBe("|");
  });
  it("EC-BHV-05 BH-KEY-P-1b the new paragraph inherits dir/textAlign/indent but not colors", () => {
    const e = mk([
      build.node(
        "paragraph",
        { dir: "rtl", textAlign: "center", indent: 2, textColor: "red" },
        T("مرحبا"),
      ),
    ]);
    caretIn(e, "مرحبا");
    press(e, "Enter");
    const second = (e.getJSON()["content"] as JSONObject[])[1] as {
      attrs: Record<string, unknown>;
    };
    expect(second.attrs).toMatchObject({ dir: "rtl", textAlign: "center", indent: 2 });
    expect(second.attrs["textColor"] ?? null).toBeNull();
  });
  it("BH-KEY-P-1c stored marks continue (bold keeps going), non-inclusive marks do not", () => {
    const e = mk([build.p(build.text("bold", build.marks.bold()))]);
    caretIn(e, "bold");
    press(e, "Enter");
    typeText(e, "x");
    expect(JSON.stringify(e.getJSON())).toContain('"text":"x","marks":[{"type":"bold"}]');
  });
  it("BH-KEY-P-2 Enter in the middle splits", () => {
    const e = mk([p("helloworld")]);
    caretIn(e, "hello");
    press(e, "Enter");
    expect(outline(e)).toBe('doc[p"hello" p"world"]');
    expect(where(e)).toBe("|world");
  });
  it("BH-KEY-P-3 Enter at the start of a non-empty block inserts a paragraph ABOVE and keeps the caret", () => {
    const e = mk([p("text")]);
    caretIn(e, "text", "before");
    press(e, "Enter");
    expect(outline(e)).toBe('doc[p"" p"text"]');
    expect(where(e)).toBe("|text");
  });
  it("BH-KEY-P-4 Enter in an empty paragraph adds another empty paragraph (never exits at doc level)", () => {
    const e = mk([p("a"), p()]);
    e.selection.set(e.tiptap.state.doc.content.size - 1);
    press(e, "Enter");
    expect(outline(e)).toBe('doc[p"a" p"" p""]');
  });
  it("EC-INP-15 heading: end → paragraph below; middle → second half is a paragraph; start → paragraph above, caret stays", () => {
    const end = mk([build.h(2, T("Title"))]);
    caretIn(end, "Title");
    press(end, "Enter");
    expect(outline(end)).toBe('doc[h2"Title" p""]');
    const mid = mk([build.h(2, T("TitleMore"))]);
    caretIn(mid, "Title");
    press(mid, "Enter");
    expect(outline(mid)).toBe('doc[h2"Title" p"More"]');
    const start = mk([build.h(2, T("Title"))]);
    caretIn(start, "Title", "before");
    press(start, "Enter");
    expect(outline(start)).toBe('doc[p"" h2"Title"]');
    expect(where(start)).toBe("|Title");
  });
  it("headingSplit:'same' keeps the heading for the second half", () => {
    const el = document.createElement("div");
    document.body.append(el);
    const e = createEditor({
      preset: "blocks",
      features: { behaviors: { headingSplit: "same" } },
      content: build.doc(build.h(1, T("AB"))),
    });
    e.mount(el);
    open.push(e);
    caretIn(e, "A");
    press(e, "Enter");
    expect(outline(e)).toBe('doc[h1"A" h1"B"]');
  });
  it("Enter with a range selection replaces the selection and splits", () => {
    const e = mk([p("abcdef")]);
    selectText(e, "cd");
    press(e, "Enter");
    expect(outline(e)).toBe('doc[p"ab" p"ef"]');
  });
  it("the inline preset consumes Enter (a one-line document never splits, never throws)", () => {
    const e = mk([p("one line")], "inline");
    caretIn(e, "one");
    expect(() => press(e, "Enter")).not.toThrow();
    expect(outline(e)).toBe('doc[p"one line"]');
  });
  it("EC-BHV-10 BH-KEY-P-6 Mod-Enter inserts a paragraph below the container and moves there", () => {
    const e = mk([build.callout("info", p("inside")), p("after")]);
    caretIn(e, "inside");
    press(e, "Enter", { mod: true });
    expect(outline(e)).toBe('doc[callout[p"inside"] p"" p"after"]');
    expect(where(e)).toBe("|");
  });
});

describe("BH-KEY-P: Backspace / Delete (docs/internals/behaviors.md §4.1)", () => {
  it("heading: first Backspace at start converts to a paragraph (text kept)", () => {
    const e = mk([p("a"), build.h(2, T("Head"))]);
    caretIn(e, "Head", "before");
    press(e, "Backspace");
    expect(outline(e)).toBe('doc[p"a" p"Head"]');
  });
  it("EC-BHV-07 paragraph at start merges into the previous text block; the survivor keeps its id", () => {
    const e = mk([p("one"), p("two")]);
    const id = (e.getJSON()["content"] as JSONObject[])[0]?.["attrs"] as { id: string };
    caretIn(e, "two", "before");
    press(e, "Backspace");
    expect(outline(e)).toBe('doc[p"onetwo"]');
    const survivor = (e.getJSON()["content"] as JSONObject[])[0] as { attrs: { id: string } };
    expect(survivor.attrs.id).toBe(id.id);
    expect(where(e)).toBe("one|two");
  });
  it("EC-SEL-04 previous block is an atom: Backspace selects it (nothing deleted), second Backspace deletes it", () => {
    const e = mk([p("a"), build.hr(), p("b")]);
    caretIn(e, "b", "before");
    press(e, "Backspace");
    expect(outline(e)).toBe('doc[p"a" hr p"b"]');
    expect(where(e)).toBe("node:divider");
    press(e, "Backspace");
    expect(outline(e)).toBe('doc[p"a" p"b"]');
  });
  it("empty paragraph after an atom: Backspace deletes the empty block and selects the atom", () => {
    const e = mk([p("a"), build.hr(), p()]);
    e.selection.set(e.tiptap.state.doc.content.size - 1);
    press(e, "Backspace");
    expect(outline(e)).toBe('doc[p"a" hr]');
    expect(where(e)).toBe("node:divider");
  });
  it("previous block is an isolating container (toggle): Backspace selects it", () => {
    const e = mk([build.toggle([T("S")], p("body")), p("after")]);
    caretIn(e, "after", "before");
    press(e, "Backspace");
    expect(where(e)).toBe("node:toggle");
    expect(outline(e)).toContain('p"after"');
  });
  it("Delete at the end of a block with an atom next selects the atom", () => {
    const e = mk([p("a"), build.hr()]);
    caretIn(e, "a");
    press(e, "Delete");
    expect(where(e)).toBe("node:divider");
    expect(outline(e)).toBe('doc[p"a" hr]');
  });
  it("a lone selected atom is replaced by an empty paragraph, never leaving an invalid document", () => {
    const e = mk([build.hr()]);
    e.selection.set(0, 1);
    press(e, "Backspace");
    expect(outline(e)).toBe('doc[p""]');
  });
  it("code block: Backspace at start of an empty block → paragraph; non-empty → no-op", () => {
    const empty = mk([build.node("codeBlock", {})]);
    empty.selection.set(1);
    press(empty, "Backspace");
    expect(outline(empty)).toBe('doc[p""]');
    const full = mk([p("a"), build.code(null, "x = 1")]);
    caretIn(full, "x = 1", "before");
    expect(press(full, "Backspace")).toBe(true);
    expect(outline(full)).toBe('doc[p"a" code"x = 1"]');
  });
  it("callout: Backspace at the start of its first paragraph unwraps one level (text kept)", () => {
    const e = mk([build.callout("info", p("inside"))]);
    caretIn(e, "inside", "before");
    press(e, "Backspace");
    expect(outline(e)).toBe('doc[p"inside"]');
  });
});

describe("BH-KEY-C: containers (docs/internals/behaviors.md §4.4, §4.5)", () => {
  it("EC-CON-07 callout/quote: Enter on the empty last paragraph exits below; the empty line is removed", () => {
    for (const make of [
      (...b: JSONObject[]) => build.callout("info", ...b),
      (...b: JSONObject[]) => build.quote(...b),
    ]) {
      const e = mk([make(p("text"), p())]);
      e.selection.set(e.tiptap.state.doc.content.size - 2);
      press(e, "Enter");
      expect(outline(e)).toMatch(/^doc\[(callout|q)\[p"text"\] p""\]$/);
    }
  });
  it("EC-CON-01 toggle: Enter at the end of the summary opens it and enters the body (creating a paragraph)", () => {
    const e = mk([
      build.node(
        "toggle",
        {},
        build.node("toggleSummary", {}, T("Sum")),
        build.node("toggleContent", {}),
      ),
    ]);
    caretIn(e, "Sum");
    press(e, "Enter");
    expect(outline(e)).toBe('doc[toggle[summary"Sum" body[p""]]]');
    expect(where(e)).toBe("|");
  });
  it("toggle: Enter in the middle of the summary moves the tail into the body's first paragraph", () => {
    const e = mk([build.toggle([T("HeadTail")], p("existing"))]);
    caretIn(e, "Head");
    press(e, "Enter");
    expect(outline(e)).toBe('doc[toggle[summary"Head" body[p"Tail" p"existing"]]]');
    expect(where(e)).toBe("|Tail");
  });
  it("toggle: Enter on the empty last body paragraph exits below the toggle", () => {
    const e = mk([build.toggle([T("S")], p("b"), p())]);
    e.selection.set(e.tiptap.state.doc.content.size - 3);
    // Open it first so the selection may live in the body.
    e.commands.toggleOpen(1);
    e.selection.set(e.tiptap.state.doc.content.size - 3);
    press(e, "Enter");
    expect(outline(e)).toBe('doc[toggle[summary"S" body[p"b"]] p""]');
  });
  it("EC-CON-02 toggle: Backspace on an empty summary of an empty toggle turns it into a paragraph", () => {
    const e = mk([
      build.node("toggle", {}, build.node("toggleSummary", {}), build.node("toggleContent", {})),
    ]);
    e.selection.set(2);
    press(e, "Backspace");
    expect(outline(e)).toBe('doc[p""]');
  });
  it("toggle: Backspace at the start of a summary with text unwraps the toggle without losing text", () => {
    const e = mk([build.toggle([T("Sum")], p("body"))]);
    caretIn(e, "Sum", "before");
    press(e, "Backspace");
    expect(outline(e)).toBe('doc[p"Sum" p"body"]');
  });
  it("toggle: Mod-Enter in the summary opens/closes; closing moves a selection out of the hidden body", () => {
    const e = mk([build.toggle([T("S")], p("hidden"))]);
    caretIn(e, "S");
    press(e, "Enter", { mod: true });
    caretIn(e, "hidden");
    expect(where(e)).toBe("hidden|");
    press(e, "ArrowUp"); // (native in a browser; here only checks no crash)
    e.commands.toggleOpen(1);
    expect(where(e).includes("S")).toBe(true);
  });
});

describe("BH-KEY-L: lists (docs/internals/behaviors.md §4.2)", () => {
  it("EC-BHV-06 Enter at the end of an item WITH children creates the new item as the FIRST child (outliner)", () => {
    const e = mk([
      build.node("bulletList", {}, build.node("listItem", {}, p("parent"), build.ul([p("child")]))),
    ]);
    caretIn(e, "parent");
    press(e, "Enter");
    expect(outline(e)).toBe('doc[ul[li[p"parent" ul[li[p""] li[p"child"]]]]]');
    expect(where(e)).toBe("|");
  });
  it("EC-LST-01 Enter at the end of an item without children adds a sibling; empty item lifts out", () => {
    const e = mk([build.ul([p("a")])]);
    caretIn(e, "a");
    press(e, "Enter");
    expect(outline(e)).toBe('doc[ul[li[p"a"] li[p""]]]');
    press(e, "Enter");
    expect(outline(e)).toBe('doc[ul[li[p"a"]] p""]');
  });
  it("Tab on the first item is consumed (no focus jump); on a later item it sinks", () => {
    const e = mk([build.ul([p("a")], [p("b")])]);
    caretIn(e, "a");
    expect(press(e, "Tab")).toBe(true);
    expect(outline(e)).toBe('doc[ul[li[p"a"] li[p"b"]]]');
    caretIn(e, "b");
    press(e, "Tab");
    expect(outline(e)).toBe('doc[ul[li[p"a" ul[li[p"b"]]]]]');
    press(e, "Tab", { shift: true });
    expect(outline(e)).toBe('doc[ul[li[p"a"] li[p"b"]]]');
  });
  it("EC-LST-08 Mod-Enter in a task item toggles checked", () => {
    const e = mk([build.tasks([false, T("todo")])]);
    caretIn(e, "todo");
    press(e, "Enter", { mod: true });
    expect(outline(e)).toBe('doc[tl[ti+[p"todo"]]]');
    press(e, "Enter", { mod: true });
    expect(outline(e)).toBe('doc[tl[ti[p"todo"]]]');
  });
});

describe("BH-KEY-K: code block (docs/internals/behaviors.md §4.3)", () => {
  it("Enter keeps the indentation and adds one step after an opening brace", () => {
    const e = mk([build.code("js", "  if (x) {")]);
    caretIn(e, "{");
    press(e, "Enter");
    expect(outline(e)).toBe('doc[code"  if (x) {\\n    "]');
  });
  it("three Enters at the end exit below; Mod-Enter exits immediately", () => {
    const e = mk([build.code(null, "a")]);
    caretIn(e, "a");
    press(e, "Enter");
    press(e, "Enter");
    press(e, "Enter");
    expect(outline(e)).toBe('doc[code"a" p""]');
    const m = mk([build.code(null, "a")]);
    caretIn(m, "a");
    press(m, "Enter", { mod: true });
    expect(outline(m)).toBe('doc[code"a" p""]');
  });
  it("Tab inserts an indent step; Shift-Tab outdents the line", () => {
    const e = mk([build.code(null, "x")]);
    caretIn(e, "x", "before");
    press(e, "Tab");
    expect(outline(e)).toBe('doc[code"  x"]');
    press(e, "Tab", { shift: true });
    expect(outline(e)).toBe('doc[code"x"]');
  });
});

describe("BH-TAB: paragraph indent", () => {
  it("EC-INP-21 Tab/Shift-Tab change the indent attribute within 0–8 and are always consumed", () => {
    const e = mk([p("text")]);
    caretIn(e, "text");
    expect(press(e, "Tab")).toBe(true);
    expect(outline(e)).toBe('doc[p>1"text"]');
    for (let i = 0; i < 12; i++) press(e, "Tab");
    expect(outline(e)).toBe('doc[p>8"text"]');
    for (let i = 0; i < 12; i++) press(e, "Tab", { shift: true });
    expect(outline(e)).toBe('doc[p"text"]');
  });
  it("EC-INP-21 tabMode:'focus' leaves Tab to the browser", () => {
    const el = document.createElement("div");
    document.body.append(el);
    const e = createEditor({
      preset: "blocks",
      features: { behaviors: { tabMode: "focus" } },
      content: build.doc(p("x")),
    });
    e.mount(el);
    open.push(e);
    caretIn(e, "x");
    expect(press(e, "Tab")).toBe(false);
  });
});

describe("BH-SEL: selection model (docs/internals/behaviors.md §2)", () => {
  it("EC-BHV-02 Esc ladder: caret → block → parent container → … → doc level clears (caret at first selected block start)", () => {
    const e = mk([build.callout("info", p("inner")), p("outer")]);
    caretIn(e, "inner");
    press(e, "Escape");
    expect(where(e)).toBe("blocks:1");
    press(e, "Escape"); // parent container (callout) in doc
    expect(where(e)).toBe("blocks:1");
    press(e, "Escape"); // doc level → clear
    expect(where(e)).toBe("|inner");
  });
  it("EC-SEL-06 staged Mod-a: block text → container → whole document", () => {
    const e = mk([build.callout("info", p("one"), p("two")), p("outer")]);
    caretIn(e, "one");
    press(e, "a", { mod: true });
    expect(where(e)).toBe("[one]");
    press(e, "a", { mod: true });
    expect(where(e)).toBe("blocks:2");
    press(e, "a", { mod: true });
    expect(where(e)).toBe("all");
  });
  it("EC-SEL-12 block selection: Arrow moves, Shift extends/shrinks, Backspace deletes all in ONE undo step", () => {
    const e = mk([p("a"), p("b"), p("c"), p("d")]);
    caretIn(e, "a");
    press(e, "Escape");
    press(e, "ArrowDown", { shift: true });
    press(e, "ArrowDown", { shift: true });
    expect(where(e)).toBe("blocks:3");
    press(e, "ArrowUp", { shift: true });
    expect(where(e)).toBe("blocks:2");
    press(e, "ArrowDown");
    expect(where(e)).toBe("blocks:1");
    press(e, "Backspace"); // deletes block "c"
    expect(outline(e)).toBe('doc[p"a" p"b" p"d"]');
    e.commands.undo();
    expect(outline(e)).toBe('doc[p"a" p"b" p"c" p"d"]');
  });
  it("EC-SEL-11 typing with blocks selected continues in the first block (nothing is replaced)", () => {
    const e = mk([p("a"), p("b")]);
    caretIn(e, "a");
    press(e, "Escape");
    typeText(e, "X");
    expect(outline(e)).toBe('doc[p"aX" p"b"]');
  });
  it("Enter on a block selection edits: caret at the end of the first block", () => {
    const e = mk([p("abc"), p("d")]);
    caretIn(e, "abc");
    press(e, "Escape");
    press(e, "Enter");
    expect(where(e)).toBe("abc|");
  });
  it("EC-DND-11 EC-SEL-13 Mod-Shift-Arrow moves the current block / block selection among siblings in one step; edges are consumed", () => {
    const e = mk([p("a"), p("b"), p("c")]);
    caretIn(e, "b");
    press(e, "ArrowDown", { mod: true, shift: true });
    expect(outline(e)).toBe('doc[p"a" p"c" p"b"]');
    expect(where(e)).toBe("b|");
    expect(press(e, "ArrowDown", { mod: true, shift: true })).toBe(true);
    press(e, "ArrowUp", { mod: true, shift: true });
    press(e, "ArrowUp", { mod: true, shift: true });
    expect(outline(e)).toBe('doc[p"b" p"a" p"c"]');
    e.commands.undo();
    e.commands.undo();
    expect(outline(e)).toBe('doc[p"a" p"c" p"b"]');
  });
  it("moving a list item moves its subtree; Mod-d duplicates with fresh ids", () => {
    const e = mk([
      build.node(
        "bulletList",
        {},
        build.node("listItem", {}, p("a"), build.ul([p("a1")])),
        build.node("listItem", {}, p("b")),
      ),
    ]);
    caretIn(e, "a", "before");
    press(e, "ArrowDown", { mod: true, shift: true });
    expect(outline(e)).toBe('doc[ul[li[p"b"] li[p"a" ul[li[p"a1"]]]]]');
    press(e, "d", { mod: true });
    const ids: string[] = [];
    JSON.stringify(e.getJSON(), (k, v) => (k === "id" && typeof v === "string" ? ids.push(v) : v));
    expect(new Set(ids).size).toBe(ids.length);
    expect(outline(e)).toContain('li[p"a" ul[li[p"a1"]]] li[p"a" ul[li[p"a1"]]]');
  });
});

describe("modes", () => {
  it("locked behaves like readOnly for edits but keeps selection/navigation", () => {
    const e = mk([p("text")]);
    e.setMode("locked");
    expect(e.isEditable).toBe(false);
    caretIn(e, "text");
    press(e, "Enter");
    typeText(e, "x");
    expect(outline(e)).toBe('doc[p"text"]');
    expect(where(e)).toBe("text|");
  });
});

describe("EC-INP: markdown input rules and typography", () => {
  const typed = (
    blocks: JSONObject[],
    text: string,
    preset: "blocks" | "chat" = "blocks",
    locale?: string,
  ): MuharrirEditor => {
    const el = document.createElement("div");
    document.body.append(el);
    const e = createEditor({
      preset,
      ...(locale ? { locale } : {}),
      content: build.doc(...blocks),
    });
    e.mount(el);
    open.push(e);
    e.selection.set(1);
    typeText(e, text);
    return e;
  };
  it("EC-INP-01 a rule fires, then Backspace reverts to the typed text", () => {
    const e = typed([p()], "# ");
    expect(outline(e)).toBe('doc[h1""]');
    press(e, "Backspace");
    expect(outline(e)).toBe('doc[p"# "]');
  });
  it("headings, quote, lists, task list, divider and code fence fire at block start", () => {
    expect(outline(typed([p()], "### "))).toBe('doc[h3""]');
    expect(outline(typed([p()], "> "))).toBe('doc[q[p""]]');
    expect(outline(typed([p()], "- "))).toBe('doc[ul[li[p""]]]');
    expect(outline(typed([p()], "3. "))).toBe('doc[ol[li[p""]]]');
    expect(outline(typed([p()], "1) "))).toBe('doc[ol[li[p""]]]');
    expect(outline(typed([p()], "[] "))).toBe('doc[tl[ti[p""]]]');
    expect(outline(typed([p()], "```js "))).toBe("doc[code]");
    expect(outline(typed([p()], "---"))).toContain("hr");
  });
  it("EC-INP-07 '1.5 million' and '2024.' never become lists", () => {
    expect(outline(typed([p()], "1.5 million"))).toBe('doc[p"1.5 million"]');
    expect(outline(typed([p()], "In 2024. Next"))).toBe('doc[p"In 2024. Next"]');
  });
  it("EC-INP-02 rules do not fire inside a code block or inline code", () => {
    const e = typed([build.code(null, "")], "# ");
    expect(outline(e)).toBe('doc[code"# "]');
  });
  it("marks: **bold**, *italic*, ~~strike~~, ==highlight==, `code`, ^sup^, ~sub~", () => {
    const e = typed([p()], "**b** *i* ~~s~~ ==h== `c` x^2^ H~2~O ");
    const json = JSON.stringify(e.getJSON());
    for (const m of ["bold", "italic", "strike", "highlight", "code", "superscript", "subscript"])
      expect(json).toContain(`"type":"${m}"`);
    expect(e.getText()).toBe("b i s h c x2 H2O ");
  });
  it("EC-INP-06 underscores: italic only at word boundaries; snake_case_names and 2*3*4 are untouched", () => {
    expect(JSON.stringify(typed([p()], "_italic_ ").getJSON())).toContain('"type":"italic"');
    const snake = typed([p()], "use snake_case_name here");
    expect(JSON.stringify(snake.getJSON())).not.toContain("italic");
    expect(snake.getText()).toBe("use snake_case_name here");
    expect(JSON.stringify(typed([p()], "2*3*4 ").getJSON())).not.toContain("italic");
  });
  it("EC-INP-04 inline math with the currency guard", () => {
    expect(JSON.stringify(typed([p()], "$x^2$").getJSON())).toContain('"type":"mathInline"');
    expect(JSON.stringify(typed([p()], "costs $5 and $10 total").getJSON())).not.toContain(
      "mathInline",
    );
    expect(JSON.stringify(typed([p()], "$ x$").getJSON())).not.toContain("mathInline");
    expect(JSON.stringify(typed([p()], "$x $").getJSON())).not.toContain("mathInline");
  });
  it("math block `$$ ` and GFM alert `> [!NOTE] ` convert", () => {
    expect(outline(typed([p()], "$$ "))).toContain("mathBlock");
    const e = typed([p()], "> [!WARNING] ");
    expect(outline(e)).toBe('doc[callout[p""]]');
    expect(JSON.stringify(e.getJSON())).toContain('"variant":"warning"');
  });
  it("[text](url) becomes a link only for allowed URLs", () => {
    const ok = typed([p()], "[site](https://example.com)");
    expect(JSON.stringify(ok.getJSON())).toContain('"href":"https://example.com"');
    const bad = typed([p()], "[x](javascript:alert(1))");
    expect(JSON.stringify(bad.getJSON())).not.toContain('"type":"link"');
  });
  it("typography: (c) -> ... -- and quotes are locale-aware (EC-INP-19)", () => {
    expect(typed([p()], "(c) a -> b... c -- d").getText()).toBe("© a → b… c — d");
    expect(typed([p()], 'say "hi" it\'s').getText()).toBe("say “hi” it’s");
    expect(typed([p()], 'dit "oui"', "blocks", "fr").getText()).toBe("dit « oui »");
    expect(typed([p()], 'er sagte "ja"', "blocks", "de").getText()).toBe("er sagte „ja“");
    // Arabic: never insert Latin-style quotes.
    expect(typed([p()], 'قال "نعم"', "blocks", "ar").getText()).toBe('قال "نعم"');
  });
  it("typography 'quotes' keeps quotes and the ellipsis and never makes dashes, arrows or symbols", () => {
    const el = document.createElement("div");
    document.body.append(el);
    const e = createEditor({
      preset: "blocks",
      features: { behaviors: { typography: "quotes" } },
      content: build.doc(p()),
    });
    e.mount(el);
    open.push(e);
    e.selection.set(1);
    typeText(e, 'say "hi" wait... run --force a -> b (c)');
    expect(e.getText()).toBe("say “hi” wait… run --force a -> b (c)");
  });
  it("typography is off inside code and when disabled", () => {
    expect(typed([build.code(null, "")], '"x" ->').getText()).toBe('"x" ->');
    const el = document.createElement("div");
    document.body.append(el);
    const e = createEditor({
      preset: "blocks",
      features: { behaviors: { typography: false } },
      content: build.doc(p()),
    });
    e.mount(el);
    open.push(e);
    e.selection.set(1);
    typeText(e, '"x" ->');
    expect(e.getText()).toBe('"x" ->');
  });
});
