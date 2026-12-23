// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { build, createContentEngine, createEditor, type JSONObject } from "../src/index.ts";

const engine = createContentEngine({ preset: "blocks" });
const doc = engine.compiled.schema;
const canon = (j: JSONObject): JSONObject => engine.canonical(engine.load(j).json);
const stripIds = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(stripIds);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) if (k !== "id") out[k] = stripIds(v);
    if (out["attrs"] && Object.keys(out["attrs"] as object).length === 0) out["attrs"] = undefined;
    return JSON.parse(JSON.stringify(out));
  }
  return value;
};
const T = build.text;

const SAMPLES: Record<string, JSONObject> = {
  callout: build.doc(build.callout("warning", build.p(T("careful")), build.p(T("really")))),
  "callout with icon": build.doc(
    build.node("callout", { variant: "tip", iconKind: "emoji", icon: "💡" }, build.p(T("idea"))),
  ),
  toggle: build.doc(build.toggle([T("Summary")], build.p(T("hidden body")))),
  "toggle heading": build.doc(
    build.node(
      "toggle",
      { level: 2 },
      build.node("toggleSummary", {}, T("H")),
      build.node("toggleContent", {}, build.p(T("b"))),
    ),
  ),
  columns: build.doc(
    build.columns([build.p(T("left"))], [build.p(T("middle"))], [build.p(T("right"))]),
  ),
  pageBreak: build.doc(build.p(T("a")), build.pageBreak(), build.p(T("b"))),
  mathBlock: build.doc(build.mathBlock("\\int_0^1 x^2 \\, dx")),
  mathInline: build.doc(build.p(T("Euler: "), build.mathInline("e^{i\\pi}+1=0"), T(" done"))),
  toc: build.doc(build.h(1, T("Title")), build.toc(), build.h(2, T("Section"))),
  "quote variant": build.doc(
    build.node("blockquote", { variant: "large", cite: "Ada" }, build.p(T("q"))),
  ),
};

describe("block features: schema and lossless levels", () => {
  for (const [name, d] of Object.entries(SAMPLES)) {
    it(`${name}: loads without issues and keeps its node types`, () => {
      const loaded = engine.load(d);
      expect(loaded.issues).toEqual([]);
      const types = new Set<string>();
      JSON.stringify(d, (k, v) => (k === "type" && typeof v === "string" ? types.add(v) : v));
      for (const t of types) expect(JSON.stringify(loaded.json)).toContain(`"type":"${t}"`);
    });
    it(`${name}: JSON is a fixed point and the editor reproduces it`, () => {
      const once = canon(d);
      expect(canon(once)).toEqual(once);
      const e = createEditor({ preset: "blocks", content: d });
      expect(stripIds(engine.canonical(e.getJSON()))).toEqual(stripIds(once));
      e.destroy();
    });
    it(`${name}: HTML-lossless restores exactly; portable HTML re-parses to the same structure`, () => {
      const json = engine.load(d).json;
      const lossless = engine.fromHTMLLossless(engine.toHTMLLossless(json));
      expect(lossless.exact).toBe(true);
      expect(engine.canonical(lossless.json)).toEqual(engine.canonical(json));
      const portable = engine.load(engine.toHTML(json), "html").json;
      expect(stripIds(engine.canonical(portable))).toEqual(stripIds(engine.canonical(json)));
    });
  }

  it("Markdown round-trips the expressible forms (GFM alert, :::toggle, :::columns, $$, [TOC], page break)", () => {
    for (const name of [
      "callout",
      "toggle",
      "toggle heading",
      "columns",
      "pageBreak",
      "mathBlock",
      "mathInline",
      "toc",
    ]) {
      const json = engine.load(SAMPLES[name] as JSONObject).json;
      const md = engine.toMarkdown(json).output;
      const back = engine.load(md, "markdown").json;
      expect(stripIds(engine.canonical(back)), `${name}\n${md}`).toEqual(
        stripIds(engine.canonical(json)),
      );
    }
  });

  it("callout: canonical variants use GFM alerts, everything else the :::callout container", () => {
    const md = (variant: string | null, extra: Record<string, unknown> = {}): string =>
      engine.toMarkdown(
        engine.load(
          build.doc(build.node("callout", { variant, ...extra } as never, build.p(T("x")))),
        ).json,
      ).output;
    expect(md("warning")).toBe("> [!WARNING]\n> x");
    expect(md("danger")).toBe("> [!CAUTION]\n> x");
    expect(md("success")).toContain(":::callout");
    expect(md("info", { iconKind: "emoji", icon: "🔥" })).toContain(":::callout");
    // Ordinary quotes are untouched by the alert handler.
    const quote = engine.toMarkdown(
      engine.load(build.doc(build.quote(build.p(T("plain"))))).json,
    ).output;
    expect(quote).toBe("> plain");
    const alert = engine.load("> [!IMPORTANT]\n> read this\n>\n> and this", "markdown").json;
    expect(JSON.stringify(alert)).toContain('"variant":"warning"');
  });

  it("sanitizes untrusted attributes (variants, icons, urls, levels, latex size, columns)", () => {
    const load = (n: JSONObject): JSONObject => engine.load(build.doc(n)).json;
    const first = (j: JSONObject): Record<string, unknown> =>
      ((j["content"] as JSONObject[])[0] as { attrs: Record<string, unknown> }).attrs;
    expect(
      first(
        load(
          build.node(
            "callout",
            {
              variant: "<script>",
              iconKind: "image",
              icon: "javascript:alert(1)",
              color: "nope",
            } as never,
            build.p(),
          ),
        ),
      ),
    ).toMatchObject({ variant: null, icon: null, color: null });
    expect(
      first(
        load(
          build.node(
            "toggle",
            { level: 99, open: "yes" } as never,
            build.node("toggleSummary", {}),
            build.node("toggleContent", {}),
          ),
        ),
      ),
    ).toMatchObject({ level: null, open: null });
    expect(String(first(load(build.mathBlock("x".repeat(30_000))))["latex"]).length).toBe(20_000);
    expect(first(load(build.node("toc", { minLevel: 4, maxLevel: 2 })))).toMatchObject({
      minLevel: 4,
      maxLevel: 4,
    });
    const cols = load(
      build.node(
        "columns",
        { gap: "huge" } as never,
        build.node("column", { width: -3 }, build.p()),
        build.node("column", {}, build.p()),
      ),
    );
    expect(first(cols)["gap"]).toBeNull();
  });

  it("repairs invalid structure: a single column / empty toggle / stray summary are normalized, never thrown", () => {
    const bad = build.doc(
      build.node("columns", {}, build.node("column", {}, build.p(T("only")))),
      build.node("toggle", {}),
      build.node("toggleSummary", {}, T("orphan")),
    );
    const { json, issues } = engine.load(bad);
    expect(issues.length).toBeGreaterThan(0);
    expect(() => doc.nodeFromJSON(json).check()).not.toThrow();
  });

  it("pasted KaTeX markup yields a math node with its TeX source", () => {
    const html =
      '<p>See <span class="katex"><span class="katex-mathml"><math><semantics><mrow><mi>x</mi></mrow><annotation encoding="application/x-tex">x^2</annotation></semantics></math></span><span class="katex-html">x²</span></span></p>';
    const json = engine.load(html, "html").json;
    expect(JSON.stringify(json)).toContain('"latex":"x^2"');
  });

  it("static HTML of every new block is plain, script-free semantic markup", () => {
    for (const d of Object.values(SAMPLES)) {
      const html = engine.toHTML(engine.load(d).json);
      expect(html).not.toMatch(/<script|javascript:|\son\w+=/i);
    }
    expect(engine.toHTML(engine.load(SAMPLES["toggle"] as JSONObject).json)).toContain("<details");
    expect(engine.toHTML(engine.load(SAMPLES["callout"] as JSONObject).json)).toContain(
      'role="note"',
    );
  });

  it("the default block type is still the paragraph (new containers never become the schema default)", () => {
    expect(doc.nodes["doc"]?.contentMatch.defaultType?.name).toBe("paragraph");
    expect(doc.nodes["blockquote"]?.contentMatch.defaultType?.name).toBe("paragraph");
  });

  it("fidelity report lists what Markdown cannot carry for the new blocks", () => {
    const r = engine.report(
      engine.load(
        build.doc(build.node("callout", { variant: "info", textAlign: "center" }, build.p())),
      ).json,
      "markdown",
    );
    expect(r.losses.some((l) => l.type === "callout" && l.attrs.includes("textAlign"))).toBe(true);
  });

  it("presets: article has callout+math, blocks has everything, chat has none of them", () => {
    const has = (preset: string, f: string): boolean =>
      createContentEngine({ preset: preset as never }).compiled.features.has(f);
    expect(has("article", "callout")).toBe(true);
    expect(has("blocks", "toggle") && has("blocks", "columns") && has("blocks", "toc")).toBe(true);
    expect(has("document", "pageBreak")).toBe(true);
    expect(has("chat", "callout")).toBe(false);
  });
});
