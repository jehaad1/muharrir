// @vitest-environment jsdom
import { caretIn, press } from "@muharrir/testing";
import { afterEach, describe, expect, it } from "vitest";
import {
  build,
  createContentEngine,
  createEditor,
  type JSONObject,
  type MuharrirEditor,
} from "../src/index.ts";

const engine = createContentEngine({ preset: "blocks" });
const open: MuharrirEditor[] = [];
afterEach(() => {
  for (const e of open.splice(0)) e.destroy();
  document.body.replaceChildren();
});
const item = (text: string, ...children: JSONObject[]): JSONObject =>
  build.node("listItem", {}, build.p(build.text(text)), ...children);
const types = (json: JSONObject): string[] => {
  const out: string[] = [];
  const walk = (n: unknown): void => {
    if (n && typeof n === "object") {
      const node = n as { type?: string; content?: unknown[] };
      if (node.type) out.push(node.type);
      node.content?.forEach(walk);
    }
  };
  walk(json);
  return out;
};

describe("EC-LST-07 · list items containing code, images, tables and toggles", () => {
  const extras: [string, JSONObject][] = [
    ["codeBlock", build.node("codeBlock", {}, build.text("const a = 1"))],
    ["image", build.node("image", { src: "https://example.com/a.png", alt: "a" })],
    [
      "table",
      build.node(
        "table",
        {},
        build.node("tableRow", {}, build.node("tableCell", {}, build.p(build.text("c")))),
      ),
    ],
    [
      "toggle",
      build.node(
        "toggle",
        {},
        build.node("toggleSummary", {}, build.text("sum")),
        build.node("toggleContent", {}, build.p(build.text("body"))),
      ),
    ],
  ];
  for (const [name, node] of extras) {
    it(`a list item may contain a ${name} after its first paragraph and survives load, HTML and Markdown-free round trips`, () => {
      const doc = build.doc(build.node("bulletList", {}, item("one", node), item("two")));
      const loaded = engine.load(doc).json;
      expect(types(loaded)).toContain(name);
      const back = engine.fromHTMLLossless(engine.toHTMLLossless(loaded));
      expect(types(back.json)).toContain(name);
      expect(JSON.stringify(engine.canonical(back.json))).toBe(
        JSON.stringify(engine.canonical(loaded)),
      );
    });
  }

  it("indenting and outdenting an item keeps its rich children attached, and the item keeps its id", () => {
    const e = createEditor({
      preset: "blocks",
      content: build.doc(
        build.node("bulletList", {}, item("one"), item("two", extras[0]?.[1] as JSONObject)),
      ),
    });
    const el = document.createElement("div");
    document.body.append(el);
    e.mount(el);
    open.push(e);
    const idOf = (): string => {
      let id = "";
      e.tiptap.state.doc.descendants((n) => {
        if (n.type.name === "listItem" && n.textContent.startsWith("two"))
          id = String(n.attrs["id"]);
      });
      return id;
    };
    const before = idOf();
    caretIn(e, "two");
    expect(press(e, "Tab")).toBe(true); // sink under "one"
    expect(JSON.stringify(e.getJSON())).toContain("const a = 1");
    expect(idOf()).toBe(before);
    expect(press(e, "Tab", { shift: true })).toBe(true); // lift back
    const json = JSON.stringify(e.getJSON());
    expect(json.indexOf("two")).toBeLessThan(json.indexOf("const a = 1")); // still after its own paragraph
    expect(idOf()).toBe(before);
  });
});
