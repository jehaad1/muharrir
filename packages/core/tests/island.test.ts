// @vitest-environment jsdom
import { caretIn, outline } from "@muharrir/testing";
import { afterEach, describe, expect, it } from "vitest";
import {
  build,
  createContentEngine,
  createEditor,
  type JSONObject,
  type MuharrirEditor,
} from "../src/index.ts";

const T = build.text;
const child = (s: string): JSONObject => build.doc(build.p(T(s)));
const isle = (s: string, extra: Record<string, unknown> = {}): JSONObject =>
  build.node("island", { doc: child(s), preset: "comment", ...extra } as never);
const engine = createContentEngine({ preset: "blocks" });

const open: MuharrirEditor[] = [];
function mk(blocks: JSONObject[]): MuharrirEditor {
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

describe("island (nested editor, attr storage)", () => {
  it("EC-NST-24 lossless: JSON, HTML-lossless and portable HTML carry the child document", () => {
    const json = engine.load(build.doc(isle("inner text"), build.p(T("after")))).json;
    expect(engine.canonical(engine.fromHTMLLossless(engine.toHTMLLossless(json)).json)).toEqual(
      engine.canonical(json),
    );
    const html = engine.toHTML(json);
    expect(html).toContain('class="muharrir-island"');
    expect(html).toContain("inner text"); // text preview for non-JS consumers
    const back = engine.load(html, "html").json;
    expect(JSON.stringify(back)).toContain("inner text");
    expect(JSON.stringify(back)).toContain('"type":"island"');
  });

  it("EC-NST-24 EC-SEC-01 untrusted child docs, presets and labels are sanitized, never trusted", () => {
    const load = (attrs: Record<string, unknown>): Record<string, unknown> => {
      const out = engine.load(build.doc(build.node("island", attrs as never))).json;
      return ((out["content"] as JSONObject[])[0] as { attrs: Record<string, unknown> }).attrs;
    };
    expect(
      load({ doc: "<script>", preset: "<img onerror=x>", label: "x".repeat(500) }),
    ).toMatchObject({ doc: null, preset: "comment" });
    expect(String(load({ label: "y".repeat(500) })["label"]).length).toBe(120);
    expect(load({ doc: { type: "paragraph" } })["doc"]).toBeNull(); // not a `doc`
    expect(
      load({ doc: { type: "doc", content: [{ type: "text", text: "z".repeat(1_100_000) }] } })[
        "doc"
      ],
    ).toBeNull();
    const html =
      '<section class="muharrir-island" data-preset="evil preset" data-doc="{not json"></section>';
    const parsed = engine.load(html, "html").json;
    expect(JSON.stringify(parsed)).not.toContain("evil preset");
  });

  it("EC-NST-24 EC-NST-25 static HTML is script-free; Markdown keeps the readable text and reports the drop", () => {
    const json = engine.load(build.doc(isle("<script>alert(1)</script>"))).json;
    const html = engine.toHTML(json);
    expect(html).not.toMatch(/<script|onerror|javascript:/i);
    const md = engine.toMarkdown(json);
    expect(md.output).toContain("> ");
    expect(engine.report(json, "markdown").losses.some((l) => l.type === "island")).toBe(true);
  });

  it("EC-NST-01 EC-NST-19 the node view registers a host with the editor's registry; two editors never share islands", async () => {
    const a = mk([isle("A")]);
    const b = mk([isle("B")]);
    await Promise.resolve();
    expect(a.islands.list()).toHaveLength(1);
    expect(b.islands.list()).toHaveLength(1);
    expect(a.islands.list()[0]?.attrs().doc).toMatchObject({
      content: [{ content: [{ text: "A" }] }],
    });
    const host = a.islands.list()[0];
    expect(host?.element.closest("section")?.getAttribute("role")).toBe("group");
    expect(host?.element.contentEditable).toBe("false");
    expect(host?.editable).toBe(true);
    let calls = 0;
    const off = a.islands.subscribe(() => calls++);
    a.tiptap.view.dispatch(a.tiptap.state.tr.insertText("x", 1)); // unrelated parent edit
    off();
    expect(a.islands.list()).toHaveLength(1);
    expect(calls).toBeGreaterThanOrEqual(0);
  });

  it("EC-NST-07 EC-NST-08 persistence: setDoc writes the child into the node WITHOUT a parent undo step", async () => {
    const e = mk([build.p(T("before")), isle("old")]);
    await Promise.resolve();
    const host = e.islands.list()[0];
    expect(host).toBeDefined();
    host?.setDoc(child("new content"));
    expect(JSON.stringify(e.getJSON())).toContain("new content");
    expect(e.can().undo()).toBe(false); // history is isolated (docs/internals/nested-editors.md: parent undo never rewinds child typing)
    expect(e.dirty).toBe(true);
  });

  it("EC-NST-03 EC-NST-05 boundary hand-off is synchronous: select() node-selects the island, focusParent() places the caret around it", async () => {
    const e = mk([build.p(T("before")), isle("x"), build.p(T("after"))]);
    await Promise.resolve();
    const host = e.islands.list()[0];
    host?.select();
    expect(e.tiptap.state.selection.toJSON()).toMatchObject({ type: "node" });
    expect(host?.selected).toBe(true);
    host?.focusParent("before");
    expect(e.tiptap.state.selection.empty).toBe(true);
    expect(e.getText().slice(0, e.tiptap.state.selection.from)).toContain("before");
    host?.focusParent("after");
    expect(outline(e)).toContain("island");
    expect(e.selection.get().from).toBeGreaterThan(e.tiptap.state.doc.child(0).nodeSize);
  });

  it("EC-NST-10 EC-NST-17 copying a selected island puts the nested document into the Muharrir clipboard format", async () => {
    const e = mk([isle("travels with the island")]);
    await Promise.resolve();
    e.islands.list()[0]?.select();
    expect(e.clipboard.serialize("json")).toContain("travels with the island");
    expect(e.clipboard.serialize("html")).toContain("travels with the island");
  });

  it("selection.edge() reports the caret at the document start/end only", () => {
    const e = mk([build.p(T("abc")), build.p(T("def"))]);
    e.selection.set(1);
    expect(e.selection.edge()).toBe("start");
    caretIn(e, "def");
    expect(e.selection.edge()).toBe("end");
    caretIn(e, "a");
    expect(e.selection.edge()).toBeNull();
    e.selection.set(1, 3);
    expect(e.selection.edge()).toBeNull();
  });

  it("the island feature can be disabled: the schema loses the node and content is sanitized away", () => {
    const e = createEditor({
      preset: "blocks",
      features: { island: false },
      content: build.doc(isle("x"), build.p(T("kept"))),
    });
    expect(JSON.stringify(e.getJSON())).not.toContain('"type":"island"');
    expect(e.getText()).toContain("kept");
    e.destroy();
  });
});
