// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import {
  build,
  createContentEngine,
  createEditor,
  defineNestedEditorBlock,
  type JSONObject,
} from "../src/index.ts";

const T = build.text;
const child = (s: string): JSONObject => build.doc(build.p(T(s)));
const noteCard = defineNestedEditorBlock({
  id: "noteCard",
  storage: { kind: "attr" },
  editor: { preset: "comment" },
});
const synced = defineNestedEditorBlock({
  id: "syncedBlock",
  storage: { kind: "reference" },
  editor: { preset: "blocks" },
  onMissing: "empty",
  lazy: "focus",
});
const engine = createContentEngine({ preset: "blocks", extend: [noteCard, synced] });
const attrsOf = (json: JSONObject, index = 0): Record<string, unknown> =>
  ((json["content"] as { attrs: Record<string, unknown> }[])[index] ?? { attrs: {} }).attrs;

describe("defineNestedEditorBlock", () => {
  it("EC-NST-31 rejects invalid or reserved block ids", () => {
    for (const id of ["", "island", "1note", "has space", "x".repeat(40)]) {
      expect(() => defineNestedEditorBlock({ id, storage: { kind: "attr" } })).toThrow(
        /not a valid block id/,
      );
    }
  });

  it("EC-NST-31 attr storage: the child document round-trips through JSON, lossless HTML and portable HTML", () => {
    const json = engine.load(
      build.doc(build.node("noteCard", { doc: child("inner text") } as never), build.p(T("after"))),
    ).json;
    expect(attrsOf(json)["doc"]).toEqual(child("inner text"));
    expect(attrsOf(json)["preset"]).toBe("comment");
    expect(engine.canonical(engine.fromHTMLLossless(engine.toHTMLLossless(json)).json)).toEqual(
      engine.canonical(json),
    );
    const html = engine.toHTML(json);
    expect(html).toContain('data-nested="noteCard"');
    expect(html).toContain("inner text");
    expect(JSON.stringify(engine.load(html, "html").json)).toContain('"type":"noteCard"');
  });

  it("EC-NST-32 reference storage: only the id and a cached title travel; nothing from the document is stored", () => {
    const json = engine.load(
      build.doc(
        build.node("syncedBlock", {
          docId: "page:42",
          title: "Quarterly plan",
          doc: child("must not be kept"),
        } as never),
      ),
    ).json;
    expect(attrsOf(json)).toMatchObject({ docId: "page:42", title: "Quarterly plan", doc: null });
    expect(engine.toHTML(json)).toContain('data-doc-id="page:42"');
    const back = engine.load(engine.toHTML(json), "html").json;
    expect(attrsOf(back)).toMatchObject({ docId: "page:42", title: "Quarterly plan" });
    expect(engine.toMarkdown(json).output).toContain("> Quarterly plan");
  });

  it("EC-NST-32 EC-SEC-01 hostile docIds, titles and presets are sanitized", () => {
    const load = (attrs: Record<string, unknown>): Record<string, unknown> =>
      attrsOf(engine.load(build.doc(build.node("syncedBlock", attrs as never))).json);
    expect(load({ docId: "../../etc/passwd\u0000", preset: "<x>" })).toMatchObject({
      docId: null,
      preset: "blocks",
    });
    expect(load({ docId: "a b" })["docId"]).toBeNull();
    expect(String(load({ title: "t".repeat(900) })["title"]).length).toBe(200);
  });

  it("EC-NST-31 an editor declares its nested blocks and keeps the built-in island working next to them", () => {
    const e = createEditor({
      preset: "blocks",
      extend: [noteCard, synced],
      content: build.doc(build.node("island", { doc: child("a") } as never)),
    });
    const blocks = e.islands.blocks();
    expect([...blocks.keys()].sort()).toEqual(["island", "noteCard", "syncedBlock"]);
    expect(blocks.get("syncedBlock")).toMatchObject({
      storage: "reference",
      lazy: "focus",
      onMissing: "empty",
      maxDepth: 2,
      preset: "blocks",
    });
    expect(blocks.get("noteCard")?.feature?.id).toBe("noteCard");
    e.destroy();
  });

  it("EC-NST-31 two editors on one page do not share declared blocks", () => {
    const a = createEditor({ preset: "blocks", extend: [noteCard] });
    const b = createEditor({ preset: "blocks" });
    expect(a.islands.blocks().has("noteCard")).toBe(true);
    expect(b.islands.blocks().has("noteCard")).toBe(false);
    a.destroy();
    b.destroy();
  });

  it("EC-NST-32 insertBlock places a reference block with its docId, one undo step", () => {
    const e = createEditor({
      preset: "blocks",
      extend: [synced],
      content: build.doc(build.p(T("x"))),
    });
    const el = document.createElement("div");
    document.body.append(el);
    e.mount(el);
    expect(e.commands.insertBlock("syncedBlock", { docId: "page:7" })).toBe(true);
    expect(JSON.stringify(e.getJSON())).toContain('"docId":"page:7"');
    e.commands.undo();
    expect(JSON.stringify(e.getJSON())).not.toContain("syncedBlock");
    e.destroy();
    el.remove();
  });
});
