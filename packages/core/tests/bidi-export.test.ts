// @vitest-environment jsdom

import { describe, expect, it } from "vitest";
import { createContentEngine, type JSONObject } from "../src/index.ts";

const engine = createContentEngine({ preset: "blocks" });
const p = (text: string, ...marks: JSONObject[]): JSONObject => ({
  type: "paragraph",
  content: [{ type: "text", text, ...(marks.length > 0 ? { marks } : {}) }],
});

describe("EC-BID-08 · exporting RTL text", () => {
  const arabic = "ثم كتبتُ 12 ملاحظة في https://example.com/a?b=1 وانتهى";

  it("Markdown and plain text keep the LOGICAL order and add no direction marks", () => {
    const json = engine.load({ type: "doc", content: [p(arabic), p("שלום עולם 3")] }).json;
    const md = engine.toMarkdown(json).output;
    const text = engine.toText(json);
    for (const out of [md, text]) {
      expect(out).toContain(arabic);
      expect(out).toContain("שלום עולם 3");
      expect(out).not.toMatch(/[‎‏‪-‮⁦-⁩]/); // LRM/RLM/embeddings/isolates
    }
  });

  it("direction marks already typed by the author are preserved exactly (nothing is 'cleaned')", () => {
    const marked = "abc‏def⁧ghi⁩";
    const json = engine.load({ type: "doc", content: [p(marked)] }).json;
    expect(engine.toText(json)).toBe(marked);
    expect(engine.toMarkdown(json).output).toContain(marked);
  });

  it("an RTL block keeps its dir attribute in lossless HTML and drops it (reported) in Markdown", () => {
    const json = engine.load({
      type: "doc",
      content: [
        { type: "paragraph", attrs: { dir: "rtl" }, content: [{ type: "text", text: "x" }] },
      ],
    }).json;
    expect(engine.toHTML(json)).toContain('dir="rtl"');
    expect(engine.fromHTMLLossless(engine.toHTMLLossless(json)).exact).toBe(true);
    expect(
      engine
        .toMarkdown(json)
        .report.losses.some((l) => l.type === "paragraph" && l.attrs.includes("dir")),
    ).toBe(true);
  });
});
