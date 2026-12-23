import { Node } from "@tiptap/core";
import { describe, expect, it } from "vitest";
import type { JSONObject } from "../src/index.ts";
import { build, createContentEngine, defineFeature } from "../src/index.ts";

const engine = createContentEngine({
  preset: "blocks",
  features: { database: true, noteLink: true, tag: true, due: true, island: true },
});
const doc = (...content: unknown[]): JSONObject =>
  ({ type: "doc", content }) as unknown as JSONObject;
const text = (value: string, marks?: object[]): object => ({
  type: "text",
  text: value,
  ...(marks ? { marks } : {}),
});

const ACTIVE = [
  "javascript:alert(1)",
  "JaVaScRiPt:alert(1)",
  " \u0001java\tscript:alert(1)",
  "vbscript:msgbox(1)",
  "data:text/html,<script>alert(1)</script>",
];
/** The value of every attribute that holds an address (ids and words may be any text), read back as a browser would. */
const values = (html: string): string[] =>
  [
    ...html.matchAll(
      / (?:href|src|poster|action|data-(?:src|url|href|poster|image|thumb\w*))="([^"]*)"/gi,
    ),
  ].map((m) =>
    (m[1] ?? "")
      .replaceAll("&amp;", "&")
      .replaceAll("&lt;", "<")
      .split("")
      .filter((c) => c > " ")
      .join(""),
  );
const active = (html: string): string[] =>
  values(html).filter((v) => /^(?:javascript|vbscript|data:text)/i.test(v));

describe("EC-SEC-03 · HTML of a document that was never loaded", () => {
  const { nodes, marks } = engine.compiled.schema;
  // Text a person wrote (a title, a label) may be any words; only the attributes that hold an address matter here.
  const WORDS = new Set(["title", "label", "caption", "alt", "name", "description", "siteName"]);
  const evil = (attrs: Readonly<Record<string, unknown>> | undefined, url: string): object =>
    Object.fromEntries(Object.keys(attrs ?? {}).map((k) => [k, WORDS.has(k) ? "words" : url]));

  it.each(ACTIVE)("no node and no mark lets %j out", (url) => {
    for (const [name, type] of Object.entries(nodes)) {
      if (name === "doc" || name === "text") continue;
      const node = { type: name, attrs: evil(type.spec.attrs, url) };
      const html = engine.toHTML(
        doc(type.isInline ? { type: "paragraph", content: [node] } : node),
      );
      expect(active(html), name).toEqual([]);
    }
    for (const [name, type] of Object.entries(marks)) {
      const html = engine.toHTML(
        doc({
          type: "paragraph",
          content: [text("words", [{ type: name, attrs: evil(type.spec.attrs, url) }])],
        }),
      );
      expect(active(html), name).toEqual([]);
      expect(html, name).toContain("words");
    }
  });

  it("a style cannot carry anything but a color of the grammar", () => {
    const html = engine.toHTML(
      doc({ type: "paragraph", attrs: { textColor: "red;background:url(//evil.example)" } }),
    );
    expect(html).not.toContain("evil.example");
  });

  it("a block of a feature without a sanitizer cannot either", () => {
    const card = defineFeature({
      id: "card",
      group: "structure",
      nodes: ["card"],
      extensions: () => [
        Node.create({
          name: "card",
          group: "block",
          atom: true,
          addAttributes: () => ({ to: { default: null }, pic: { default: null } }),
          parseHTML: () => [{ tag: "x-card" }],
          renderHTML: ({ node }) => [
            "a",
            { href: node.attrs["to"] },
            ["img", { src: node.attrs["pic"] }],
          ],
        }),
      ],
    });
    const own = createContentEngine({ preset: "blocks", extend: [card] });
    for (const url of ACTIVE)
      expect(active(own.toHTML(doc({ type: "card", attrs: { to: url, pic: url } })))).toEqual([]);
    const fine = { to: "myapp://open/1", pic: "data:image/svg+xml,%3Csvg/%3E" };
    expect(own.toHTML(doc({ type: "card", attrs: fine }))).toBe(
      `<a href="${fine.to}"><img src="${fine.pic}"></a>`,
    );
  });

  it("the lossless file shows the same safe markup", () => {
    const html = engine.toHTMLLossless(
      doc({ type: "image", attrs: { src: "javascript:alert(1)", alt: "a" } }),
    );
    expect(html).not.toMatch(/src="javascript:/);
  });
});

describe("EC-LOD-02 · HTML and text of a document with parts the engine does not know", () => {
  const strange = doc(
    { type: "paragraph", content: [text("One "), { type: "chip", content: [text("two")] }] },
    { type: "poll", attrs: { q: 1 }, content: [{ type: "paragraph", content: [text("Three")] }] },
    { type: "poll", content: [text("Four", [{ type: "glow" }])] },
  );

  it("keeps the text and does not throw", () => {
    expect(engine.toHTML(strange)).toMatch(
      /^<p[^>]*>One two<\/p><p[^>]*>Three<\/p><p[^>]*>Four<\/p>$/,
    );
    expect(engine.toText(strange)).toBe("One two\n\nThree\n\nFour");
    expect(engine.toHTMLLossless(strange)).toContain("Three");
  });

  it("survives nodes that are not nodes", () => {
    const odd = doc(
      null,
      7,
      { type: 3 },
      { type: "paragraph", content: [null, text(""), text("x")] },
    );
    expect(engine.toHTML(odd)).toMatch(/^<p[^>]*>x<\/p>$/);
    expect(engine.toHTML({ type: "doc", content: "no" } as never)).toMatch(/^<p[^>]*><\/p>$/);
  });

  it("the parts that were right keep their ids", () => {
    const id = "abcdefghijkl";
    const html = engine.toHTML(
      doc(
        { type: "paragraph", attrs: { id }, content: [text("a")] },
        { type: "poll", content: [] },
      ),
    );
    expect(html).toContain(`data-id="${id}"`);
  });
});

describe("EC-SEC-03 · a good document is rendered as it is", () => {
  it("does not touch, copy or renumber it", () => {
    const { json } = engine.load(
      build.doc(build.h(1, build.text("Title")), build.p(build.text("Body"))),
    );
    const before = JSON.stringify(json);
    const html = engine.toHTML(json);
    expect(JSON.stringify(json)).toBe(before);
    expect(engine.toHTML(engine.compact(json))).toBe(html);
    // No id is made up for a block that has none.
    expect(engine.toHTML(doc({ type: "paragraph", content: [text("a")] }))).not.toContain(
      "data-id",
    );
  });
});
