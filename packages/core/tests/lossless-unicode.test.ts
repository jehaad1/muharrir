// @vitest-environment jsdom

import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { JSONObject } from "../src/index.ts";
import { build, createContentEngine, createEditor } from "../src/index.ts";
import { stripUnrepresentable } from "../src/schema/text-chars.ts";

const engine = createContentEngine({ preset: "blocks" });
const paragraphText = (json: JSONObject): string => {
  const first = (json["content"] as JSONObject[] | undefined)?.[0];
  const text = (first?.["content"] as JSONObject[] | undefined)?.[0];
  return typeof text?.["text"] === "string" ? text["text"] : "";
};

describe("EC-LSS-09 · Unicode fidelity", () => {
  // bidi marks and embeddings, ZWJ/ZWNJ, variation selector, non-BMP, combining mark, NBSP, tab, CRLF, BOM, word joiner
  const tricky = "a‏b‫c⁧d⁦e‍f‌g️😀é́ \t\r\nz﻿⁠";

  it("every lossless format preserves the text exactly", () => {
    const loaded = engine.load(build.doc(build.p(build.text(tricky)))).json;
    expect(paragraphText(loaded)).toBe(tricky);
    const html = engine.fromHTMLLossless(engine.toHTMLLossless(loaded));
    expect(html.exact).toBe(true);
    expect(paragraphText(html.json)).toBe(tricky);
    expect(paragraphText(engine.load(JSON.parse(JSON.stringify(loaded))).json)).toBe(tricky);
    const editor = createEditor({ content: loaded });
    expect(paragraphText(editor.getJSON())).toBe(tricky);
    editor.destroy();
  });

  it("property: arbitrary Unicode (no lone surrogates / controls) survives load and canonicalisation", () => {
    fc.assert(
      fc.property(fc.string({ unit: "binary", minLength: 1, maxLength: 40 }), (raw) => {
        const clean = stripUnrepresentable(raw).text;
        if (clean === "") return true;
        const json = engine.load(build.doc(build.p(build.text(clean)))).json;
        return paragraphText(engine.canonical(json)) === clean;
      }),
      { numRuns: 200 },
    );
  });

  it("the portable Markdown export does not normalize or drop invisible characters", () => {
    const loaded = engine.load(build.doc(build.p(build.text("x‏y‍z️")))).json;
    expect(engine.toMarkdown(loaded).output).toContain("x‏y‍z️");
  });
});

describe("EC-LSS-10 · lone surrogates, NUL and control characters", () => {
  it("are removed at load with an explicit issue; valid surrogate pairs and tab/newline stay", () => {
    const result = engine.load(build.doc(build.p(build.text("a\uD800b\u0000c\u0007d😀\te\uDC00"))));
    expect(paragraphText(result.json)).toBe("abcd😀\te");
    const issue = result.issues.find((i) => i.code === "invalid-text-chars");
    expect(issue?.severity).toBe("warn");
    expect(issue?.message).toContain("4");
  });

  it("a text run made only of such characters disappears without leaving an empty text node", () => {
    const result = engine.load(build.doc(build.p(build.text("\u0000\uD800"))));
    expect(JSON.stringify(result.json)).not.toContain('"text"');
    expect(result.issues.some((i) => i.code === "invalid-text-chars")).toBe(true);
  });

  it("clean text produces no issue and is returned untouched", () => {
    expect(stripUnrepresentable("héllo 😀").removed).toBe(0);
    expect(engine.load(build.doc(build.p(build.text("héllo 😀")))).issues).toEqual([]);
  });

  it("the exported HTML never contains NUL or an unpaired surrogate", () => {
    const json = engine.load(build.doc(build.p(build.text("a\u0000b\uD83Dc")))).json;
    const html = engine.toHTML(json);
    expect(html).not.toContain("\u0000");
    expect(new TextDecoder().decode(new TextEncoder().encode(html))).toBe(html);
  });
});
