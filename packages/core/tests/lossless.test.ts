// @vitest-environment jsdom

import { arbitraryDoc } from "@muharrir/testing";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { JSONObject } from "../src/index.ts";
import {
  build,
  createContentEngine,
  exportPackage,
  importPackage,
  readZip,
  writeZip,
} from "../src/index.ts";

const engine = createContentEngine({ preset: "blocks" });
const canon = (j: JSONObject): JSONObject => engine.canonical(engine.load(j).json);
const stripIds = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(stripIds);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (k === "id") continue;
      out[k] = stripIds(v);
    }
    if (out["attrs"] && Object.keys(out["attrs"] as object).length === 0) delete out["attrs"];
    return out;
  }
  return value;
};

describe("EC-LSS-01 · L1 lossless: Muharrir JSON, HTML-lossless, .muharrir package (Markdown: EC-LSS-03)", () => {
  it("JSON: canonical(load(canonical(d))) is a fixed point (ids, attrs, marks, structure)", () => {
    fc.assert(
      fc.property(arbitraryDoc({ ids: true }), (d) => {
        const once = canon(d);
        return JSON.stringify(canon(once)) === JSON.stringify(once);
      }),
      { numRuns: 150 },
    );
  });

  it("JSON: the editor reproduces generated documents exactly (ids preserved)", async () => {
    const { createEditor } = await import("../src/index.ts");
    fc.assert(
      fc.property(arbitraryDoc({ ids: true }), (d) => {
        const e = createEditor({ content: d });
        const out = e.getJSON();
        e.destroy();
        return JSON.stringify(engine.canonical(out)) === JSON.stringify(canon(d));
      }),
      { numRuns: 120 },
    );
  });

  it("HTML-lossless: untouched export restores EXACTLY (property)", () => {
    fc.assert(
      fc.property(arbitraryDoc({ ids: true }), (d) => {
        const json = engine.load(d).json;
        const html = engine.toHTMLLossless(json);
        const back = engine.fromHTMLLossless(html);
        return (
          back.exact &&
          JSON.stringify(engine.canonical(back.json)) === JSON.stringify(engine.canonical(json))
        );
      }),
      { numRuns: 120 },
    );
  });

  it("HTML-lossless: payload is script-safe and an edited body is NOT trusted (reported as inexact)", () => {
    const json = engine.load(
      build.doc(build.p(build.text("</script><img src=x onerror=alert(1)> & <b>"))),
    ).json;
    const html = engine.toHTMLLossless(json);
    expect(html.match(/<script/g)).toHaveLength(1);
    expect(html).not.toContain("</script><img");
    expect(engine.fromHTMLLossless(html).exact).toBe(true);
    const edited = html.replace("<p", "<p data-evil=1");
    const back = engine.fromHTMLLossless(edited);
    expect(back.exact).toBe(false);
  });

  it("portable HTML round-trips every supported attribute and mark (parse(render(d)) ≡ d)", () => {
    fc.assert(
      fc.property(arbitraryDoc({ ids: true }), (d) => {
        const json = engine.load(d).json;
        const back = engine.load(engine.toHTML(json), "html").json;
        // Block ids and attributes ride on data-* attributes; doc-level attrs are not part of body HTML.
        return JSON.stringify(engine.canonical(back)) === JSON.stringify(engine.canonical(json));
      }),
      { numRuns: 120 },
    );
  });

  it(".muharrir package: exact round trip with assets, deterministic bytes, integrity checks", () => {
    const doc = engine.load(
      build.doc(build.h(1, build.text("مرحبا")), build.p(build.text("x", build.marks.bold()))),
    ).json;
    const asset = Uint8Array.from({ length: 1000 }, (_, i) => i % 251);
    const bytes = exportPackage({
      document: doc,
      assets: { "assets/a.bin": asset },
      comments: { threads: [] },
      meta: { title: "t" },
    });
    expect(
      Array.from(
        exportPackage({
          document: doc,
          assets: { "assets/a.bin": asset },
          comments: { threads: [] },
          meta: { title: "t" },
        }),
      ),
    ).toEqual(Array.from(bytes));
    const back = importPackage(bytes);
    expect(JSON.stringify(engine.canonical(back.document))).toBe(
      JSON.stringify(engine.canonical(doc)),
    );
    expect(Array.from(back.assets["assets/a.bin"] ?? [])).toEqual(Array.from(asset));
    expect(back.comments).toEqual({ threads: [] });
    const corrupt = bytes.slice();
    corrupt[Math.floor(corrupt.length / 2)] = (corrupt[Math.floor(corrupt.length / 2)] ?? 0) ^ 0xff;
    expect(() => importPackage(corrupt)).toThrow(/corrupt|integrity|CRC|hash|Corrupt/i);
  });

  it(".muharrir package: property — export/import is the identity on canonical JSON", () => {
    fc.assert(
      fc.property(arbitraryDoc({ ids: true }), (d) => {
        const json = engine.load(d).json;
        const back = importPackage(exportPackage({ document: json })).document;
        return JSON.stringify(engine.canonical(back)) === JSON.stringify(engine.canonical(json));
      }),
      { numRuns: 80 },
    );
  });

  it("zip reader rejects path traversal and unsupported compression", () => {
    const evil = writeZip([{ path: "../escape.txt", data: new Uint8Array([1]) }]);
    expect(() => readZip(evil)).toThrow(/Unsafe path/);
    const ok = writeZip([{ path: "a.txt", data: new TextEncoder().encode("hi") }]);
    expect(readZip(ok)[0]?.path).toBe("a.txt");
  });
});

describe("L2 portable: Markdown + Fidelity Report (nothing is lost silently)", () => {
  it("round-trips the Markdown-expressible subset structurally (property, ids ignored)", () => {
    const md = createContentEngine({ preset: "blocks" });
    fc.assert(
      fc.property(arbitraryDoc({ capabilities: "markdown", ids: false }), (d) => {
        const json = md.load(d).json;
        const out = md.toMarkdown(json);
        const back = md.load(out.output, "markdown").json;
        const a = JSON.stringify(stripIds(md.canonical(back)));
        const b = JSON.stringify(stripIds(md.canonical(json)));
        if (a !== b) console.log("MD MISMATCH\n", out.output);
        return a === b && out.report.losses.length === 0;
      }),
      { numRuns: 120 },
    );
  });

  it("reports losses accurately: underline/highlight/alignment are listed, strict mode throws", () => {
    const j = engine.load(
      build.doc(
        build.node(
          "paragraph",
          { textAlign: "center", dir: "rtl" },
          build.text("hi", build.marks.underline()),
        ),
        build.p(build.text("fine")),
      ),
    ).json;
    const out = engine.toMarkdown(j);
    const losses = out.report.losses.map((l) => `${l.kind}:${l.type}:${l.attrs.join(",")}`);
    expect(losses).toContain("mark:underline:*");
    expect(
      losses.some(
        (l) => l.startsWith("node:paragraph:") && l.includes("textAlign") && l.includes("dir"),
      ),
    ).toBe(true);
    expect(() => engine.toMarkdown(j, { strict: true })).toThrow(/lose data/);
    expect(
      engine.toMarkdown(engine.load(build.doc(build.p(build.text("plain")))).json, { strict: true })
        .report.losses,
    ).toEqual([]);
  });
});
