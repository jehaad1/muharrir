// @vitest-environment jsdom

import { arbitraryDoc } from "@muharrir/testing";
import fc from "fast-check";
import { afterEach, describe, expect, it } from "vitest";
import {
  build,
  createContentEngine,
  createEditor,
  decodeText,
  exportPackage,
  importPackage,
  type JSONObject,
  type MuharrirEditor,
} from "../src/index.ts";

const text = build.text;
const engine = createContentEngine({ preset: "blocks" });
const codes = (r: { issues: readonly { code: string }[] }): string[] => r.issues.map((i) => i.code);
const blocks = (json: JSONObject): JSONObject[] => json["content"] as JSONObject[];
const open: MuharrirEditor[] = [];
afterEach(() => {
  for (const e of open.splice(0)) e.destroy();
  document.body.replaceChildren();
});

describe("EC-LOD-01 · not-a-document inputs", () => {
  it("null, numbers, arrays and a wrong root load as an empty document with a `not-a-document` issue; {type:'doc'} is one empty paragraph", () => {
    for (const input of [null, 5, [], { type: "paragraph" }, "x".length]) {
      const r = engine.load(input as never);
      expect(codes(r)).toContain("not-a-document");
      expect(blocks(r.json)).toHaveLength(1);
      expect(blocks(r.json)[0]?.["type"]).toBe("paragraph");
    }
    const empty = engine.load({ type: "doc" } as never);
    expect(blocks(empty.json)).toHaveLength(1);
  });

  it("garbage text is an E_SCHEMA error value from setContent, never a thrown exception; the document is untouched", () => {
    const el = document.createElement("div");
    document.body.append(el);
    const e = createEditor({ preset: "blocks", content: build.doc(build.p(build.text("keep"))) });
    e.mount(el);
    open.push(e);
    const r = e.setContent("not json at all" as never);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error.code).toBe("E_SCHEMA");
    expect(e.getText()).toBe("keep");
  });
});

describe("EC-LOD-02 · unknown nodes and marks", () => {
  it("an unknown node keeps its content and reports `unknown-node`; an unknown mark is dropped with `unknown-mark`", () => {
    const n = engine.load(
      build.doc({ type: "futureThing", content: [build.p(build.text("hi"))] } as never),
    );
    expect(codes(n)).toContain("unknown-node");
    expect(JSON.stringify(n.json)).toContain('"hi"');
    const m = engine.load(
      build.doc(build.p({ type: "text", text: "x", marks: [{ type: "sparkle" }] } as never)),
    );
    expect(codes(m)).toContain("unknown-mark");
    expect(JSON.stringify(m.json)).toContain('"x"');
    expect(JSON.stringify(m.json)).not.toContain("sparkle");
  });

  it("a feature that is switched off neutralises its nodes with an issue instead of failing", () => {
    const minimal = createContentEngine({ preset: "comment" });
    const r = minimal.load(build.doc(build.node("callout", {}, build.p(build.text("inside")))));
    expect(codes(r).length).toBeGreaterThan(0);
    expect(JSON.stringify(r.json)).toContain("inside");
  });
});

describe("EC-LOD-03 · invalid attributes are adjusted AND reported", () => {
  it("wrong types and out-of-range numbers become valid values with an `invalid-attr` issue", () => {
    const img = engine.load(
      build.doc(build.node("image", { src: "https://a/b.png", width: "50%" } as never)),
    );
    expect(codes(img)).toContain("invalid-attr");
    const heading = engine.load(
      build.doc(build.node("heading", { level: 99 } as never, build.text("h"))),
    );
    expect(codes(heading)).toContain("invalid-attr");
    const first = blocks(heading.json)[0] as { attrs: { level: number } };
    expect(first.attrs.level).toBe(6);
  });

  it("valid documents report nothing", () => {
    const r = engine.load(build.doc(build.h(2, build.text("ok")), build.p(build.text("fine"))));
    expect(codes(r)).not.toContain("invalid-attr");
  });
});

describe("EC-LOD-04 · duplicate, missing and malformed ids", () => {
  it("duplicates and malformed ids are replaced deterministically (unique, valid) and reported; missing ones are simply assigned", () => {
    const r = engine.load(
      build.doc(
        build.node("paragraph", { id: "dupdupdupdup" }, build.text("a")),
        build.node("paragraph", { id: "dupdupdupdup" }, build.text("b")),
        build.node("paragraph", { id: "<x>" }, build.text("c")),
        build.p(build.text("d")),
      ),
    );
    expect(codes(r)).toContain("id-repaired");
    const ids = blocks(r.json).map((b) => (b["attrs"] as { id: string }).id);
    expect(new Set(ids).size).toBe(4);
    expect(ids.every((id) => /^[A-Za-z0-9_-]{8,}$/.test(id))).toBe(true);
  });
});

describe("EC-LOD-05 · characters that cannot be represented", () => {
  it("empty text is dropped, NUL and lone surrogates are removed with an issue, bidi controls and ZWJ survive, a leading BOM in a text input is an encoding artefact", () => {
    const r = engine.load(
      build.doc(
        build.p(
          { type: "text", text: "" } as never,
          { type: "text", text: "a\u0000b\ud800c‏‍d" } as never,
        ),
      ),
    );
    expect(codes(r)).toContain("invalid-text-chars");
    expect(JSON.stringify(r.json)).toContain("abc‏‍d");
    const json = JSON.stringify(build.doc(build.p(build.text("hi"))));
    expect(blocks(engine.load(`﻿${json}`).json)).toHaveLength(1); // a BOM no longer breaks JSON.parse
    expect(engine.load("﻿# Title", "markdown").json["content"]).toBeDefined();
  });
});

describe("EC-LOD-06 · extreme inputs", () => {
  it("10 000 levels of nesting end in a `max-depth` issue, not a stack overflow (objects and JSON text)", () => {
    const r = engine.load(
      `{"type":"doc","content":[${'{"type":"blockquote","content":['.repeat(8000)}${"]}".repeat(8000)}]}`,
    );
    expect(codes(r)).toContain("max-depth");
    let deep: unknown = { type: "paragraph", content: [{ type: "text", text: "x" }] };
    for (let i = 0; i < 10_000; i++) deep = { type: "blockquote", content: [deep] };
    expect(codes(engine.load({ type: "doc", content: [deep] } as never))).toContain("max-depth");
  });

  it("a text input over `limits.maxJsonBytes` fails closed with E_LIMIT; setContent returns it as a value", () => {
    const small = createContentEngine({ preset: "blocks", limits: { maxJsonBytes: 2000 } });
    const big = JSON.stringify(build.doc(build.p(build.text("x".repeat(5000)))));
    expect(() => small.load(big)).toThrow(/limit/i);
    try {
      small.load(big);
    } catch (error) {
      expect((error as { code?: string }).code).toBe("E_LIMIT");
    }
    const el = document.createElement("div");
    document.body.append(el);
    const e = createEditor({ preset: "blocks", limits: { maxJsonBytes: 2000 } });
    e.mount(el);
    open.push(e);
    const r = e.setContent(big as never);
    expect(!r.ok && r.error.code).toBe("E_LIMIT");
  });

  it("a block count over `limits.maxBlocks` is truncated WITH an error issue, never silently", () => {
    const tiny = createContentEngine({ preset: "blocks", limits: { maxBlocks: 3 } });
    const r = tiny.load(
      build.doc(...Array.from({ length: 10 }, (_, i) => build.p(build.text(`b${i}`)))),
    );
    expect(codes(r)).toContain("max-blocks");
    expect(blocks(r.json).length).toBeLessThanOrEqual(3);
  });
});

describe("EC-LOD-11 · loading is idempotent; EC-LOD-12 · ids exist after ready", () => {
  it("property: normalize(normalize(x)) equals normalize(x) (canonical form)", () => {
    fc.assert(
      fc.property(arbitraryDoc({ ids: true, maxBlocks: 6 }), (doc) => {
        const once = engine.load(doc).json;
        const twice = engine.load(once).json;
        return JSON.stringify(engine.canonical(once)) === JSON.stringify(engine.canonical(twice));
      }),
      { numRuns: 100 },
    );
  });

  it("every block has a valid unique id right after createEditor, even when the content had none", () => {
    const e = createEditor({
      preset: "blocks",
      content: build.doc(
        build.p(build.text("a")),
        build.h(1, build.text("b")),
        build.node("bulletList", {}, build.node("listItem", {}, build.p(build.text("c")))),
      ),
    });
    open.push(e);
    const ids: string[] = [];
    e.tiptap.state.doc.descendants((n) => {
      if (n.type.spec.attrs && "id" in n.type.spec.attrs) ids.push(String(n.attrs["id"]));
    });
    expect(ids.length).toBeGreaterThanOrEqual(5);
    expect(ids.every((id) => id !== "null" && id.length >= 8)).toBe(true);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("EC-LSS-29 · file encodings", () => {
  const utf16le = (s: string): Uint8Array => {
    const out = new Uint8Array(2 + s.length * 2);
    out.set([0xff, 0xfe]);
    for (let i = 0; i < s.length; i++) {
      out[2 + i * 2] = s.charCodeAt(i) & 0xff;
      out[3 + i * 2] = s.charCodeAt(i) >> 8;
    }
    return out;
  };
  it("UTF-8 (with and without BOM) and UTF-16 LE/BE decode correctly and report when they were transcoded", () => {
    const text = '{"a":"مرحبا 👋"}';
    const utf8 = new TextEncoder().encode(text);
    expect(decodeText(utf8)).toEqual({ text, encoding: "utf-8", transcoded: false });
    const withBom = new Uint8Array([0xef, 0xbb, 0xbf, ...utf8]);
    expect(decodeText(withBom)).toEqual({ text, encoding: "utf-8", transcoded: true });
    expect(decodeText(utf16le(text))).toEqual({ text, encoding: "utf-16le", transcoded: true });
    const be = utf16le(text);
    for (let i = 2; i + 1 < be.length; i += 2)
      [be[i], be[i + 1]] = [be[i + 1] as number, be[i] as number];
    be[0] = 0xfe;
    be[1] = 0xff;
    expect(decodeText(be)).toMatchObject({ text, encoding: "utf-16be" });
    expect(engine.load(decodeText(withBom).text, "json").json).toBeDefined();
  });
});

describe("EC-LSS-14 · files that are not uploaded yet, in exports", () => {
  const doc = engine.load({
    type: "doc",
    content: [
      { type: "image", attrs: { src: null, uploadId: "upl_12345678", alt: "waiting" } },
      { type: "image", attrs: { src: "blob:https://app.test/1", alt: "tab only" } },
      { type: "image", attrs: { src: "https://cdn.test/done.png", alt: "done" } },
    ],
  } as JSONObject).json;

  it("no export carries a blob: address, and finished files keep theirs", () => {
    const html = engine.toHTML(doc);
    const markdown = engine.toMarkdown(doc).output;
    for (const out of [html, markdown]) {
      expect(out).not.toContain("blob:");
      expect(out).toContain("https://cdn.test/done.png");
    }
    expect(html).toContain('data-upload=""'); // exported as an interrupted upload, not as a finished picture
  });

  it("both reports count them; the document itself is not touched", () => {
    const before = JSON.stringify(doc);
    const loss = (format: "html" | "markdown"): unknown =>
      engine.report(doc, format).losses.find((l) => l.type === "image");
    expect(loss("html")).toMatchObject({ attrs: ["src"], count: 2 });
    expect(loss("markdown")).toMatchObject({ attrs: expect.arrayContaining(["*"]), count: 2 });
    engine.toMarkdown(doc, { sidecar: true });
    expect(JSON.stringify(doc)).toBe(before);
  });
});

describe("EC-LSS-19 · a document of the first version, through every lossless format", () => {
  const v0 = {
    type: "doc",
    attrs: { schemaVersion: 0, cover: "sea.png", lang: "??" },
    content: [
      { type: "horizontalRule" },
      { type: "paragraph", attrs: { id: "keepthisid01", mood: "calm" }, content: [text("hi")] },
    ],
  } as unknown as JSONObject; // as-ok: a legacy fixture on purpose

  it("migrated, exported and imported again it is the same canonical document", () => {
    const first = engine.load(v0);
    expect(first.status).toBe("migrated");
    const canonical = JSON.stringify(engine.canonical(first.json));
    const again = [
      engine.load(JSON.stringify(first.json)),
      engine.fromHTMLLossless(engine.toHTMLLossless(first.json)),
      engine.load(engine.toMarkdown(first.json, { sidecar: true }).output, "markdown"),
      engine.load(importPackage(exportPackage({ document: first.json })).document),
    ];
    for (const r of again) {
      expect(JSON.stringify(engine.canonical(r.json))).toBe(canonical);
      expect(r.status).toBe("current");
    }
    expect(canonical).toContain("keepthisid01");
  });

  it("every attribute that could not be kept is named in the issues, the document's own included", () => {
    const messages = engine
      .load(v0)
      .issues.map((i) => i.message)
      .join("\n");
    for (const lost of ["mood", "cover", "lang"]) expect(messages).toContain(`"${lost}"`);
    expect(engine.load(engine.load(v0).json).issues).toEqual([]);
  });
});

describe("EC-LSS-20 · import limits never cut a document in silence", () => {
  const small = createContentEngine({ preset: "blocks", limits: { maxBlocks: 4, maxDepth: 5 } });

  it("too many blocks, in every format: what fits is kept, and the cut is reported once as an error", () => {
    const words = ["one", "two", "three", "four", "five", "six"];
    const sources = [
      [words.join("\n\n"), "markdown"],
      [words.map((w) => `<p>${w}</p>`).join(""), "html"],
      [words.join("\n\n"), "text"],
      [build.doc(...words.map((w) => build.p(text(w)))), "json"],
      ["| a | b |\n| - | - |\n| c | d |", "markdown"],
    ] as const;
    for (const [source, type] of sources) {
      const r = small.load(source, type);
      expect(r.issues.filter((i) => i.code === "max-blocks")).toHaveLength(1);
      expect(r.issues.find((i) => i.code === "max-blocks")?.severity).toBe("error");
    }
    expect(small.toText(small.load(words.join("\n\n"), "markdown").json)).toContain("four");
  });

  it("a document over both limits reports both", () => {
    let deep: JSONObject = build.p(text("deep"));
    for (let i = 0; i < 8; i++) deep = build.node("blockquote", {}, deep);
    const roomy = createContentEngine({ preset: "blocks", limits: { maxBlocks: 8, maxDepth: 5 } });
    const r = roomy.load(
      build.doc(deep, ...["a", "b", "c", "d", "e"].map((t) => build.p(text(t)))),
    );
    expect(codes(r)).toContain("max-depth");
    expect(codes(r)).toContain("max-blocks");
  });

  it("a text over the size limit is refused as a whole", () => {
    const tiny = createContentEngine({ preset: "blocks", limits: { maxJsonBytes: 10 } });
    for (const type of ["json", "html", "markdown", "text"] as const)
      expect(() => tiny.load("x".repeat(11), type)).toThrow(/limit/);
  });
});
