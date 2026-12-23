// @vitest-environment jsdom
import { caretIn, press } from "@muharrir/testing";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  build,
  createContentEngine,
  createEditor,
  type JSONObject,
  type MuharrirEditor,
} from "../src/index.ts";
import { sanitizeLang } from "../src/schema/attrs.ts";

const T = build.text;
const para = (text: string, lang?: string): JSONObject =>
  lang === undefined
    ? build.p(T(text))
    : { type: "paragraph", attrs: { lang }, content: [T(text)] };
const engine = createContentEngine({ preset: "blocks" });
const open: MuharrirEditor[] = [];
function mk(blocks: JSONObject[], attrs?: JSONObject): MuharrirEditor {
  const el = document.createElement("div");
  document.body.append(el);
  const doc = build.doc(...blocks);
  const e = createEditor({
    preset: "blocks",
    content: attrs ? { ...doc, attrs: { ...(doc["attrs"] as JSONObject), ...attrs } } : doc,
  });
  e.mount(el);
  open.push(e);
  return e;
}
beforeAll(async () => {
  await import("../src/features/behaviors/expand.ts");
});
afterEach(() => {
  for (const e of open.splice(0)) e.destroy();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

/** Record the locale every `Intl.Segmenter` word segmentation is created with. */
function spyLocales(): { locales: (string | undefined)[]; restore(): void } {
  const Real = Intl.Segmenter;
  const locales: (string | undefined)[] = [];
  class Spy extends Real {
    constructor(locale?: string | string[], options?: Intl.SegmenterOptions) {
      super(locale, options);
      if (options?.granularity === "word") locales.push(Array.isArray(locale) ? locale[0] : locale);
    }
  }
  (Intl as unknown as { Segmenter: unknown }).Segmenter = Spy;
  return { locales, restore: () => ((Intl as unknown as { Segmenter: unknown }).Segmenter = Real) };
}

describe("EC-LNG-01 · the language of a part: `lang` on blocks (sanitized, rendered, round-tripped)", () => {
  it("sanitizeLang keeps valid BCP-47 tags in canonical case and refuses the rest", () => {
    expect(sanitizeLang("fr")).toBe("fr");
    expect(sanitizeLang("EN-us")).toBe("en-US");
    expect(sanitizeLang("zh-hant")).toBe("zh-Hant");
    expect(sanitizeLang("ar-EG")).toBe("ar-EG");
    for (const bad of ["", "x", "english", "en_US", "<script>", "en-", 5, null, "a".repeat(40)])
      expect(sanitizeLang(bad)).toBeNull();
  });

  it("a block's lang survives load, JSON, HTML (as the `lang` attribute) and an edit; a bad tag is reported and dropped", () => {
    const loaded = engine.load(build.doc(para("bonjour", "FR"), para("hello", "not a tag")));
    const [first, second] = (loaded.json["content"] as JSONObject[]).map(
      (b) => (b["attrs"] ?? {}) as JSONObject,
    );
    expect(first?.["lang"]).toBe("fr");
    expect(second?.["lang"] ?? null).toBeNull();
    expect(loaded.issues.map((i) => i.code)).toContain("invalid-attr");
    const html = engine.toHTML(loaded.json);
    expect(html).toMatch(/<p[^>]*\blang="fr"[^>]*>bonjour<\/p>/);
    const back = engine.load(html, "html");
    expect(JSON.stringify(back.json)).toContain('"lang":"fr"');
    const e = mk([para("hello")]);
    const id = e.blocks.list()[0]?.id as never;
    e.blocks.update(id, { attrs: { lang: "ar" } });
    expect(e.getHTML()).toMatch(/\blang="ar"/);
    expect(e.tiptap.view.dom.querySelector("p")?.getAttribute("lang")).toBe("ar");
    e.blocks.update(id, { attrs: { lang: "bogus tag" } });
    expect(e.getHTML()).not.toMatch(/\blang=/);
  });

  it("Markdown export reports the language as a loss (nothing silent)", () => {
    const out = engine.toMarkdown(engine.load(build.doc(para("bonjour", "fr"))).json);
    expect(out.report.losses.some((l) => l.attrs?.includes("lang"))).toBe(true);
  });
});

describe("EC-LNG-02 · counters and word selection segment each part in its own language", () => {
  it("stats(): a block's own tag wins, then its container's, then the document's, then `locale`", () => {
    const spy = spyLocales();
    try {
      const e = mk(
        [
          para("one two", "ja"),
          { type: "callout", attrs: { lang: "th" }, content: [para("a b"), para("c d", "de")] },
          para("plain"),
        ],
        { lang: "ar" },
      );
      e.stats();
      expect(spy.locales.filter((l) => l !== undefined)).toEqual(["ja", "th", "de", "ar"]);
      spy.locales.length = 0;
      mk([para("x y")]).stats({ locale: "fr" });
      expect(spy.locales).toEqual(["fr"]);
    } finally {
      spy.restore();
    }
  });

  it("expanding a selection finds the word with the block's language", async () => {
    const e = mk([para("alpha beta", "th")]);
    caretIn(e, "alpha");
    const spy = spyLocales();
    try {
      press(e, "ArrowRight", { mod: true, alt: true, shift: true });
      await new Promise((r) => setTimeout(r, 10));
      expect(spy.locales).toContain("th");
    } finally {
      spy.restore();
    }
  });
});
