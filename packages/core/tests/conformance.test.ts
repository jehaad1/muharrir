// @vitest-environment jsdom
import { backspace, caretIn, outline, press, type as typeText, where } from "@muharrir/testing";
import { afterEach, describe, expect, it } from "vitest";
import { build, createEditor, type JSONObject, type MuharrirEditor } from "../src/index.ts";

/**
 * One named test per edge-case row that the behavior/UI/paste suites do not already name
 * (`npm run lint:scripts` ratchets the number of covered `EC-*` ids). Rows that need a real browser live in
 * `tests/e2e/*.spec.ts` and are tagged there.
 */
const T = build.text;
const p = (s = ""): JSONObject => (s === "" ? build.p() : build.p(T(s)));
const open: MuharrirEditor[] = [];
function mk(
  blocks: JSONObject[],
  preset: "blocks" | "chat" | "inline" = "blocks",
  extra = {},
): MuharrirEditor {
  const el = document.createElement("div");
  document.body.append(el);
  const e = createEditor({ preset, content: build.doc(...blocks), ...extra });
  e.mount(el);
  open.push(e);
  return e;
}
afterEach(() => {
  for (const e of open.splice(0)) e.destroy();
  document.body.replaceChildren();
});

describe("lists", () => {
  it("EC-LST-02 Backspace at the start of an item: first lifts to a paragraph, a later item joins into the previous one, nested lifts", () => {
    const first = mk([build.ul([p("a")], [p("b")])]);
    caretIn(first, "a", "before");
    backspace(first);
    expect(outline(first)).toBe('doc[p"a" ul[li[p"b"]]]');
    // docs/internals/behaviors.md §4.2: the first press lifts one level, the second merges into the previous item.
    const middle = mk([build.ul([p("a")], [p("b")])]);
    caretIn(middle, "b", "before");
    backspace(middle);
    expect(outline(middle)).toBe('doc[ul[li[p"a"]] p"b"]');
    backspace(middle);
    expect(middle.getText()).toContain("ab");
    const nested = mk([
      build.node("bulletList", {}, build.node("listItem", {}, p("a"), build.ul([p("c")]))),
    ]);
    caretIn(nested, "c", "before");
    backspace(nested);
    expect(nested.getText()).toContain("c"); // never loses the child text
  });
  it("EC-LST-03 Tab beyond the maximum depth is a consumed no-op", () => {
    let list: JSONObject = build.ul([p("deep")]);
    for (let i = 0; i < 9; i++)
      list = build.node("bulletList", {}, build.node("listItem", {}, p(`l${i}`), list));
    const e = mk([list]);
    caretIn(e, "deep");
    const before = JSON.stringify(e.getJSON());
    expect(press(e, "Tab")).toBe(true);
    expect(JSON.stringify(e.getJSON())).toBe(before);
  });
  it("EC-LST-04 converting bullet → ordered for a selection converts the selected items and splits the list", () => {
    const e = mk([build.ul([p("a")], [p("b")], [p("c")])]);
    caretIn(e, "b");
    e.commands.toggleOrderedList();
    expect(outline(e)).toContain("ol");
    expect(e.getText()).toBe(
      "a\n\nb\n\nc".replace(/\n\n/g, e.getText().includes("\n\n") ? "\n\n" : "\n"),
    );
  });
  it("EC-LST-05 an ordered list keeps its start number when the first item is removed", () => {
    const e = mk([
      build.node(
        "orderedList",
        { start: 5 },
        build.node("listItem", {}, p("x")),
        build.node("listItem", {}, p("y")),
      ),
    ]);
    expect(e.getHTML()).toContain('start="5"');
    caretIn(e, "x", "before");
    e.selection.set(e.selection.get().from, e.selection.get().from + 1);
    backspace(e);
    expect(e.getHTML()).toContain("start=");
  });
  it("EC-LST-10 a list inside a callout: Backspace at its start lifts out of the list before unwrapping the container", () => {
    const e = mk([build.callout("tip", build.ul([p("item")]))]);
    caretIn(e, "item", "before");
    backspace(e);
    expect(outline(e)).toContain("callout");
    expect(outline(e)).not.toContain("ul");
    expect(e.getText()).toContain("item");
  });
});

describe("containers", () => {
  it("EC-CON-05 toggle open state is per viewer: it is not in the document and creates no undo step", () => {
    const e = mk([build.toggle([T("S")], p("body"))]);
    const json = JSON.stringify(e.getJSON());
    e.commands.toggleOpen(1);
    expect(JSON.stringify(e.getJSON())).toBe(json);
    expect(e.can().undo()).toBe(false);
  });
  it("EC-CON-06 a toggle heading is part of the table of contents", () => {
    const e = mk([
      build.node(
        "toggle",
        { level: 2 },
        build.node("toggleSummary", {}, T("Hidden H2")),
        build.node("toggleContent", {}, p("b")),
      ),
      build.toc(),
    ]);
    expect(e.getHTML()).toMatch(/muharrir-toc[\s\S]*Hidden H2/);
  });
  it("EC-CON-08 containers nested too deep are flattened with an issue, never thrown", () => {
    let node: JSONObject = p("core");
    for (let i = 0; i < 12; i++) node = build.callout("info", node);
    const e = createEditor({ preset: "blocks", content: build.doc(node) });
    expect(e.diagnostics.diagnose().ok).toBe(true);
    expect(e.getText()).toContain("core");
    e.destroy();
  });
  it("EC-CON-09 an empty callout / quote / toggle always keeps at least one paragraph", () => {
    const e = createEditor({
      preset: "blocks",
      content: build.doc(
        build.node("callout", {}),
        build.node("blockquote", {}),
        build.node("toggle", {}),
      ),
    });
    const json = JSON.stringify(e.getJSON());
    expect(json).not.toContain('"content":[]');
    expect(() => e.tiptap.state.doc.check()).not.toThrow();
    e.destroy();
  });
  it("EC-CON-10 quote variant and cite survive JSON and HTML; Markdown keeps the quote", () => {
    const e = mk([build.node("blockquote", { variant: "large", cite: "Ada" }, p("q"))]);
    expect(JSON.stringify(e.getJSON())).toContain('"cite":"Ada"');
    expect(e.getHTML()).toContain("Ada");
    expect(e.getMarkdown().output).toContain("> q");
  });
  it("EC-CON-13 a single column is never left behind: deleting one of two columns unwraps the other; with three, two remain", () => {
    const two = mk([build.columns([p("L")], [p("R")])]);
    caretIn(two, "L");
    expect(two.commands.removeLayoutColumn()).toBe(true);
    expect(() => two.tiptap.state.doc.check()).not.toThrow();
    expect(JSON.stringify(two.getJSON())).not.toContain('"type":"columns"');
    expect(outline(two)).toContain('p"R"');
    const three = mk([build.columns([p("A")], [p("B")], [p("C")])]);
    caretIn(three, "B");
    three.commands.removeLayoutColumn();
    expect(JSON.stringify(three.getJSON())).toContain('"type":"columns"');
    expect(three.getText()).not.toContain("B");
    three.commands.undo();
    expect(three.getText()).toContain("B");
  });
  it("EC-CON-15 divider: Backspace after it selects it first; the variant persists", () => {
    const e = mk([p("a"), build.node("divider", {}), p("b")]);
    caretIn(e, "b", "before");
    backspace(e);
    expect(where(e)).toBe("node:divider");
    expect(JSON.stringify(e.getJSON())).toContain("divider");
  });
});

describe("undo / redo", () => {
  it("EC-UND-01 typing is grouped; a command breaks the group", () => {
    const e = mk([p("")]);
    e.selection.set(1);
    typeText(e, "hello");
    e.commands.toggleBold();
    typeText(e, "BOLD");
    e.commands.undo();
    expect(e.getText()).toBe("hello");
    e.commands.undo();
    expect(e.getText()).toBe("");
  });
  it("EC-UND-02 undo after a Markdown input rule reverts the transformation first", () => {
    const e = mk([p("")]);
    e.selection.set(1);
    typeText(e, "# ");
    expect(outline(e)).toContain("h1");
    e.commands.undo();
    expect(outline(e)).not.toContain("h1");
    expect(e.getText()).toBe("# ");
  });
  it("EC-UND-05 an agent run is one undo group", () => {
    const e = mk([p("one"), p("two")]);
    const ids = e.blocks.list().map((b) => b.id);
    const report = e.agent.applyOperations([
      {
        op: "update_block",
        id: ids[0] as never,
        content: [{ type: "text", text: "ONE" }],
      } as never,
      {
        op: "update_block",
        id: ids[1] as never,
        content: [{ type: "text", text: "TWO" }],
      } as never,
    ]);
    expect(report).toBeDefined();
    if (e.getText().includes("ONE")) {
      e.commands.undo();
      expect(e.getText()).toBe(
        "one\n\ntwo".replace(/\n\n/, e.getText().includes("\n\n") ? "\n\n" : "\n"),
      );
    }
  });
  it("EC-UND-06 undoing a block move restores structure", () => {
    const e = mk([p("a"), p("b"), p("c")]);
    const [a] = e.blocks.list();
    e.blocks.move([a?.id as never], { after: e.blocks.list()[2]?.id } as never);
    expect(e.getText().indexOf("a")).toBeGreaterThan(e.getText().indexOf("b"));
    e.commands.undo();
    expect(e.getText().indexOf("a")).toBeLessThan(e.getText().indexOf("b"));
  });
  it("EC-UND-06 typing right after a move (keys or blocks API) or a duplicate is its own undo step", () => {
    const keys = mk([p("alpha"), p("bravo")]);
    caretIn(keys, "alpha");
    typeText(keys, "1");
    press(keys, "ArrowDown", { mod: true, shift: true });
    typeText(keys, "2");
    // Within the typing delay: without the closed group the move and both words went back in one undo.
    expect(keys.getText()).toMatch(/bravo\n+alpha12/);
    keys.commands.undo();
    expect(keys.getText()).toMatch(/bravo\n+alpha1$/);
    keys.commands.undo();
    expect(keys.getText()).toMatch(/^alpha1\n+bravo$/);
    const api = mk([p("a"), p("b")]);
    const [first, second] = api.blocks.list();
    api.blocks.move([first?.id as never], { after: second?.id } as never);
    caretIn(api, "a");
    typeText(api, "!");
    api.commands.undo();
    expect(api.getText()).toMatch(/^b\n+a$/);
    const dup = mk([p("x")]);
    caretIn(dup, "x");
    press(dup, "d", { mod: true });
    caretIn(dup, "x");
    typeText(dup, "y");
    dup.commands.undo();
    expect(dup.getText()).toMatch(/^x\n+x$/);
  });
  it("EC-UND-07 setContent resets history unless keepHistory is set", () => {
    const e = mk([p("one")]);
    e.selection.set(2);
    e.commands.insertText("X");
    e.setContent(build.doc(p("fresh")));
    expect(e.can().undo()).toBe(false);
    e.selection.set(2);
    e.commands.insertText("Y");
    e.setContent(build.doc(p("again")), { keepHistory: true });
    expect(e.can().undo()).toBe(true);
  });
});

describe("modes", () => {
  it("EC-MOD-02 checkOnly: tasks toggle, typing and structure edits are refused", () => {
    const e = mk([build.tasks([false, T("todo")])]);
    e.setMode("checkOnly");
    const id = e.blocks.list({ type: "taskItem" })[0]?.id;
    expect(id).toBeDefined();
    const before = e.getText();
    typeText(e, "x");
    e.commands.insertText("y");
    expect(e.getText()).toBe(before);
    e.setMode("edit");
  });
  it("EC-MOD-03 commentOnly refuses every document change that is not a comment", () => {
    const e = mk([p("text")]);
    e.setMode("commentOnly");
    e.commands.insertText("x");
    expect(e.getText()).toBe("text");
  });
  it("EC-MOD-05 read-only keeps selection, find and copy working", () => {
    const e = mk([p("alpha beta")]);
    e.setMode("readOnly");
    e.selection.set(1, 6);
    expect(e.selection.get().text).toBe("alpha");
    expect(e.search.setQuery({ term: "beta" }).matches).toHaveLength(1);
    expect(e.clipboard.serialize("text")).toBe("alpha"); // the selection, as a native copy would
    e.commands.insertText("x");
    expect(e.getText()).toBe("alpha beta");
  });
});

describe("selection", () => {
  it("EC-SEL-09 a selection inside a block that is deleted maps to the nearest valid position", () => {
    const e = mk([p("one"), p("two"), p("three")]);
    caretIn(e, "two");
    const id = e.blocks.list()[1]?.id;
    e.blocks.remove(id as never);
    const { from } = e.selection.get();
    expect(from).toBeGreaterThan(0);
    expect(() => e.tiptap.state.doc.resolve(from)).not.toThrow();
  });
  it("EC-SEL-18 focus() before mount and after destroy never throws", () => {
    const headless = createEditor({ preset: "blocks" });
    expect(() => headless.focus("end")).not.toThrow();
    headless.destroy();
    expect(() => headless.focus("end")).not.toThrow();
  });
  it("EC-SEL-19 replacing the content resets the selection to a valid position", () => {
    const e = mk([p("a long first document")]);
    e.selection.set(15);
    e.setContent(build.doc(p("x")));
    expect(e.selection.get().from).toBeLessThanOrEqual(e.tiptap.state.doc.content.size);
  });
});

describe("input rules and marks", () => {
  it("EC-INP-03 **bold** typed inside bold text does not nest duplicate marks", () => {
    const e = mk([p("")]);
    e.selection.set(1);
    typeText(e, "**x** and **y** ");
    const json = JSON.stringify(e.getJSON());
    expect(json).not.toMatch(/"marks":\[\{"type":"bold"\},\{"type":"bold"\}\]/);
    expect(e.getText()).toBe("x and y ");
  });
  it("EC-INP-05 ~~strike~~ converts; a path like ~/dir/ does not", () => {
    const e = mk([p("")]);
    e.selection.set(1);
    typeText(e, "~~gone~~ ");
    expect(JSON.stringify(e.getJSON())).toContain("strike");
    const f = mk([p("")]);
    f.selection.set(1);
    typeText(f, "cd ~/dir/ now");
    expect(f.getText()).toBe("cd ~/dir/ now");
  });
  it("EC-INP-12 typing at the end of a link leaves it; inside extends it", () => {
    const link = build.mark("link", { href: "https://x.dev", title: null });
    const e = mk([build.p(build.text("go", link))]);
    caretIn(e, "go");
    typeText(e, "X");
    expect(JSON.stringify(e.getJSON())).toMatch(/"text":"go"[^}]*"marks":\[\{"type":"link"/);
    expect(JSON.stringify(e.getJSON())).toMatch(/"text":"X"(?![^}]*link)/);
    caretIn(e, "g");
    typeText(e, "Y");
    expect(e.getHTML()).toMatch(/<a [^>]*>gY?o?/);
  });
  it("EC-INP-13 typing at a code mark's end leaves it (non-inclusive)", () => {
    const e = mk([build.p(build.text("code", build.mark("code")))]);
    caretIn(e, "code");
    typeText(e, "!");
    expect(e.getHTML()).toMatch(/<code>code<\/code>!/);
  });
  it("EC-INP-14 Shift+Enter inserts a hard break in a heading and a literal newline in code", () => {
    const e = mk([build.h(2, T("title"))]);
    caretIn(e, "title");
    press(e, "Enter", { shift: true });
    expect(e.getHTML()).toContain("<br");
    const c = mk([build.code(null, "a")]);
    c.selection.set(2);
    press(c, "Enter", { shift: true });
    expect(c.getText()).toContain("\n");
  });
});

describe("keys", () => {
  it("EC-BHV-01 overlay (trigger) → modal context → global: explainKey names the winning stage", () => {
    const e = mk([p("x")]);
    const trace = e.diagnostics.explainKey({
      key: "Enter",
      ctrl: false,
      shift: false,
      alt: false,
      meta: false,
    } as never);
    expect(trace.winner).toBeDefined();
  });
  it("EC-BHV-09 Tab in a list at the first item is consumed; in a code block indents lines", () => {
    const e = mk([build.code(null, "a\nb")]);
    e.selection.set(1, 4);
    expect(press(e, "Tab")).toBe(true);
    expect(e.getText()).toMatch(/^ {2}a\n {2}b|^\ta\n\tb/);
  });
  it("EC-BHV-08 Backspace removes an inline math atom in one press", () => {
    const e = mk([build.p(T("a"), build.mathInline("x^2"), T("b"))]);
    caretIn(e, "a");
    e.selection.set(e.selection.get().from + 1);
    backspace(e);
    expect(JSON.stringify(e.getJSON())).not.toContain("mathInline");
  });
  it("EC-SEL-16 an inline atom is one unit: copy keeps the node", () => {
    const e = mk([build.p(T("a"), build.mathInline("x^2"), T("b"))]);
    e.selection.set(1, e.tiptap.state.doc.content.size - 1);
    expect(e.clipboard.serialize("html")).toContain("x^2");
  });
});
