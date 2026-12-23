// @vitest-environment jsdom

import { describe, expect, it } from "vitest";
import type { JSONObject } from "../src/index.ts";
import { createContentEngine, createEditor } from "../src/index.ts";

const img = (attrs: JSONObject): JSONObject => ({
  type: "image",
  attrs: { src: "https://example.com/a.png", ...attrs },
});
const h = (level: number, text: string): JSONObject => ({
  type: "heading",
  attrs: { level },
  content: [{ type: "text", text }],
});
const cell = (type: "tableCell" | "tableHeader"): JSONObject => ({
  type,
  attrs: { colspan: 1, rowspan: 1 },
  content: [{ type: "paragraph" }],
});
const table = (header: boolean): JSONObject => ({
  type: "table",
  content: [{ type: "tableRow", content: [cell(header ? "tableHeader" : "tableCell")] }],
});
const lint = (...blocks: JSONObject[]) =>
  createEditor({ content: { type: "doc", content: blocks } }).diagnostics.a11y();

describe("EC-MED-21 · alternative text policy", () => {
  it("an image without alt is reported; alt text passes; an EMPTY alt is a deliberate decorative mark", () => {
    const issues = lint(img({}), img({ alt: "A cat" }), img({ alt: "" }));
    expect(issues.map((i) => i.code)).toEqual(["alt-missing"]);
    expect(issues[0]?.type).toBe("image");
    expect(issues[0]?.blockId).toMatch(/^[0-9A-Za-z]{12}$/);
  });

  it("the decorative mark survives every lossless path instead of collapsing to 'missing'", () => {
    const engine = createContentEngine({ preset: "blocks" });
    const json = engine.load({ type: "doc", content: [img({ alt: "" })] }).json;
    const alt = (j: JSONObject): unknown =>
      ((j["content"] as JSONObject[])[0]?.["attrs"] as JSONObject | undefined)?.["alt"];
    expect(alt(json)).toBe("");
    expect(alt(engine.fromHTMLLossless(engine.toHTMLLossless(json)).json)).toBe("");
    expect(engine.toHTML(json)).toContain('alt=""');
    expect(engine.toMarkdown(json).output).toContain("![](");
  });
});

describe("EC-MED-21 · requireAlt option", () => {
  const doc = { type: "doc", content: [img({}), img({ alt: "" })] } satisfies JSONObject;

  it("marks the missing-alt findings as required, only when the option is on; decorative still passes", () => {
    const on = createEditor({ content: doc, features: { image: { requireAlt: true } } });
    const off = createEditor({ content: doc });
    expect(on.diagnostics.a11y().map((i) => [i.code, i.required])).toEqual([["alt-missing", true]]);
    expect(off.diagnostics.a11y().map((i) => [i.code, i.required])).toEqual([
      ["alt-missing", false],
    ]);
  });

  it("the selection context of an image tells the UI that alt is required", () => {
    const on = createEditor({ content: doc, features: { image: { requireAlt: true } } });
    on.selection.set(1);
    const ctx = on.selection.media();
    expect(ctx?.requireAlt).toBe(true);
    const off = createEditor({ content: doc });
    off.selection.set(1);
    expect(off.selection.media()?.requireAlt).toBe(false);
  });
});

describe("EC-A11-05 · structure lint (alt, heading levels, table headers)", () => {
  it("flags a heading level that skips a step, not a descent", () => {
    expect(lint(h(1, "a"), h(2, "b"), h(3, "c"), h(2, "d"), h(1, "e")).length).toBe(0);
    const issues = lint(h(1, "a"), h(3, "skipped"));
    expect(issues.map((i) => i.code)).toEqual(["heading-skip"]);
  });

  it("flags a table without a header row and accepts one with a header cell", () => {
    expect(lint(table(false)).map((i) => i.code)).toEqual(["table-header"]);
    expect(lint(table(true))).toEqual([]);
  });

  it("is on demand and bounded: a document of thousands of problems reports at most 200", () => {
    const many = Array.from({ length: 500 }, () => img({}));
    expect(lint(...many)).toHaveLength(200);
  });
});

describe("EC-A11-05 · the lint follows document changes", () => {
  it("subscribers see the new document version of the transaction they are notified about", () => {
    const editor = createEditor({ content: { type: "doc", content: [img({ alt: "x" })] } });
    const seen: number[] = [];
    editor.subscribe(() => seen.push(editor.version));
    const before = editor.version;
    expect(before).toBeGreaterThanOrEqual(0);
    editor.selection.set(1);
    editor.commands.updateImage({ pos: 0, attrs: { alt: null } });
    expect(seen.at(-1)).toBe(before + 1);
    expect(editor.diagnostics.a11y().map((i) => i.code)).toEqual(["alt-missing"]);
  });
});

describe("EC-A11-05 · links without text", () => {
  const link = (text: string, href = "https://example.com"): JSONObject => ({
    type: "text",
    text,
    marks: [{ type: "link", attrs: { href } }],
  });
  const para = (...inline: JSONObject[]): JSONObject => ({ type: "paragraph", content: inline });

  it("flags a link made only of whitespace; a named link, and a link next to text, pass", () => {
    expect(lint(para(link("   "))).map((i) => i.code)).toEqual(["link-empty"]);
    expect(lint(para(link("read the docs"))).length).toBe(0);
    expect(
      lint(para({ type: "text", text: "see " }, link("docs"), { type: "text", text: " now" }))
        .length,
    ).toBe(0);
  });

  it("treats adjacent link text with the same target as one link", () => {
    expect(lint(para(link(" "), link("x"))).length).toBe(0);
    expect(
      lint(para(link(" ", "https://a.test"), link("x", "https://b.test"))).map((i) => i.code),
    ).toEqual(["link-empty"]);
  });

  it("looks inside tables", () => {
    const cellWith = (inline: JSONObject): JSONObject => ({
      type: "tableHeader",
      attrs: { colspan: 1, rowspan: 1 },
      content: [para(inline)],
    });
    const t: JSONObject = {
      type: "table",
      content: [{ type: "tableRow", content: [cellWith(link("  "))] }],
    };
    expect(lint(t).map((i) => i.code)).toEqual(["link-empty"]);
  });
});
