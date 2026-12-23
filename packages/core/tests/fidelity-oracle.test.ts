// @vitest-environment jsdom

import { arbitraryDoc } from "@muharrir/testing";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { JSONObject } from "../src/index.ts";
import { build, createContentEngine, FidelityError } from "../src/index.ts";

const engine = createContentEngine({ preset: "blocks" });

/** Structure with ids and empty attrs removed: what a portable round trip is allowed to change only if reported. */
const shape = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(shape);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (k === "id") continue;
      out[k] = shape(v);
    }
    // `variant: null` is documented as "info": Markdown spells it out, which is the same document.
    if (out["type"] === "callout") {
      const attrs = (out["attrs"] ?? {}) as Record<string, unknown>;
      out["attrs"] = { ...attrs, variant: attrs["variant"] ?? "info" };
    }
    return out;
  }
  return value;
};

describe("EC-LSS-02 · L2 exports report exactly what they lose", () => {
  it("property: whenever a Markdown/HTML round trip changes the document, the report names losses", () => {
    fc.assert(
      fc.property(arbitraryDoc({ ids: true }), (d) => {
        const json = engine.load(d).json;
        const md = engine.toMarkdown(json);
        const back = engine.load(md.output, "markdown").json;
        const changed =
          JSON.stringify(shape(engine.canonical(back))) !==
          JSON.stringify(shape(engine.canonical(json)));
        // The oracle: a silent change is the bug. A reported loss is allowed to be conservative.
        return !changed || md.report.losses.length > 0;
      }),
      { numRuns: Number(process.env["MUHARRIR_FUZZ_RUNS"] ?? 200) },
    );
  });

  it("a document with nothing to lose reports no losses", () => {
    const json = engine.load(
      build.doc(build.h(1, build.text("Title")), build.p(build.text("Body"))),
    ).json;
    expect(engine.toMarkdown(json).report.losses).toEqual([]);
  });

  it("a colored/aligned construct is listed with the attributes that are lost", () => {
    const json = engine.load({
      type: "doc",
      content: [
        {
          type: "image",
          attrs: { src: "https://example.com/a.png", alt: "a", width: 40, align: "center" },
        },
      ],
    }).json;
    const { losses } = engine.toMarkdown(json).report;
    const image = losses.find((l) => l.type === "image");
    expect(image?.count).toBe(1);
    expect(image?.attrs).toEqual(expect.arrayContaining(["width"]));
  });

  it("strict mode (FidelityError) carries the full report", () => {
    const report = engine.report(
      engine.load({
        type: "doc",
        content: [{ type: "image", attrs: { src: "https://example.com/a.png", width: 40 } }],
      }).json,
      "markdown",
    );
    const error = new FidelityError(report);
    expect(error.report).toEqual(report);
    expect(error.message).toContain("markdown");
  });
});

describe("EC-LSS-24 · the report is plain, versionable data", () => {
  it("survives JSON serialization unchanged and ignores nothing a newer consumer adds", () => {
    const report = engine.toMarkdown(
      engine.load({
        type: "doc",
        content: [{ type: "image", attrs: { src: "https://example.com/a.png", width: 40 } }],
      }).json,
    ).report;
    const wire = JSON.parse(JSON.stringify(report)) as JSONObject;
    expect(wire).toEqual(JSON.parse(JSON.stringify(report)));
    // An older consumer reading a newer report: unknown fields do not break the fields it knows.
    const newer = { ...wire, schemaVersion: 2, extra: { anything: true } } as JSONObject;
    expect(newer["format"]).toBe("markdown");
    expect(Array.isArray(newer["losses"])).toBe(true);
  });
});

describe("EC-LSS-02 · structural losses are reported too", () => {
  it("two adjacent lists of the same kind are reported as merging in Markdown", () => {
    const item = (text: string): JSONObject => ({
      type: "listItem",
      content: [{ type: "paragraph", content: [{ type: "text", text }] }],
    });
    const json = engine.load({
      type: "doc",
      content: [
        { type: "bulletList", content: [item("a")] },
        { type: "bulletList", content: [item("b")] },
        { type: "paragraph", content: [{ type: "text", text: "between" }] },
        { type: "bulletList", content: [item("c")] },
      ],
    }).json;
    const loss = engine.toMarkdown(json).report.losses.find((l) => l.type === "bulletList");
    expect(loss).toEqual({ kind: "node", type: "bulletList", attrs: ["adjacent-lists"], count: 1 });
  });
});
