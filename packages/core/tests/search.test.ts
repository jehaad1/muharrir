import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { JSONObject } from "../src/index.ts";
import { createEditor, createSearchEngine } from "../src/index.ts";

const t = (text: string, marks?: JSONObject[]): JSONObject => ({
  type: "text",
  text,
  ...(marks ? { marks } : {}),
});
const p = (...inline: JSONObject[]): JSONObject => ({ type: "paragraph", content: inline });
const docOf = (...blocks: JSONObject[]): JSONObject => ({ type: "doc", content: blocks });
const ed = (...blocks: JSONObject[]) => createEditor({ content: docOf(...blocks) });
const texts = (e: ReturnType<typeof createEditor>, q: Parameters<typeof e.search.setQuery>[0]) =>
  e.search.setQuery(q).matches.map((m) => m.text);

describe("search: matching", () => {
  it("EC-FND-01 match spans mark boundaries as ONE match", () => {
    const e = ed(p(t("hel", [{ type: "bold" }]), t("lo wor"), t("ld", [{ type: "italic" }])));
    const r = e.search.setQuery({ term: "hello world" });
    expect(r.total).toBe(1);
    expect(r.matches[0]?.text).toBe("hello world");
  });

  it("EC-FND-02 matches across a hard break as a space", () => {
    const e = ed(p(t("one"), { type: "hardBreak" }, t("two")));
    expect(e.search.setQuery({ term: "one two" }).total).toBe(1);
    expect(e.search.setQuery({ term: "one\ntwo" }).total).toBe(1);
  });

  it("EC-FND-03 never crosses block boundaries", () => {
    const e = ed(p(t("alpha")), p(t("beta")));
    expect(e.search.setQuery({ term: "alphabeta" }).total).toBe(0);
    expect(e.search.setQuery({ term: "a b" }).total).toBe(0);
  });

  it("EC-FND-04 diacritics fold in both directions, exact mode distinguishes", () => {
    const e = ed(p(t("café CAFÉ cafe")));
    expect(e.search.setQuery({ term: "cafe" }).total).toBe(3);
    expect(e.search.setQuery({ term: "café" }).total).toBe(3);
    expect(
      e.search.setQuery({ term: "cafe", ignoreDiacritics: false }).matches.map((m) => m.text),
    ).toEqual(["cafe"]);
    expect(
      e.search.setQuery({ term: "cafe", caseSensitive: true, ignoreDiacritics: false }).total,
    ).toBe(1);
  });

  it("EC-FND-04 Hebrew niqqud", () => {
    const e = ed(p(t("שָׁלוֹם שלום")));
    expect(e.search.setQuery({ term: "שלום" }).total).toBe(2);
  });

  it("EC-FND-05 Arabic tashkeel, alef variants, ya/alef-maqsura, tatweel; ta-marbuta only when loose", () => {
    const e = ed(p(t("مُحَمَّد محمد أحمد احمد إحمد مدرسة")));
    expect(e.search.setQuery({ term: "محمد" }).total).toBe(2);
    expect(e.search.setQuery({ term: "احمد" }).total).toBe(3);
    expect(e.search.setQuery({ term: "مدرسه" }).total).toBe(0);
    expect(e.search.setQuery({ term: "مدرسه", arabicFolding: "loose" }).total).toBe(1);
    expect(
      e.search.setQuery({ term: "محمد", arabicFolding: "off", ignoreDiacritics: false }).total,
    ).toBe(1);
  });

  it("EC-FND-05 highlights cover the original (decorated) text exactly", () => {
    const e = ed(p(t("قال مُحَمَّد ذلك")));
    const m = e.search.setQuery({ term: "محمد" }).matches[0];
    expect(m?.text).toBe("مُحَمَّد");
    expect(e.tiptap.state.doc.textBetween(m?.from ?? 0, m?.to ?? 0)).toBe("مُحَمَّد");
  });

  it("EC-FND-06 whole word: Arabic, apostrophes, digits, hyphens", () => {
    const e = ed(p(t("بالعالم عالم don't stop 42x 42 well-known")));
    expect(texts(e, { term: "عالم", mode: "wholeWord" })).toEqual(["عالم"]);
    expect(texts(e, { term: "don", mode: "wholeWord" })).toEqual([]);
    expect(texts(e, { term: "42", mode: "wholeWord" })).toEqual(["42"]);
    expect(texts(e, { term: "well", mode: "wholeWord" })).toEqual(["well"]);
  });

  it("EC-FND-08 length-changing folds map to exact original ranges", () => {
    const e = ed(p(t("ﬁne Straße ﬁnal")));
    const m = e.search.setQuery({ term: "fi" }).matches;
    expect(m.map((x) => x.text)).toEqual(["ﬁ", "ﬁ"]);
    for (const x of m) expect(e.tiptap.state.doc.textBetween(x.from, x.to)).toBe("ﬁ");
  });

  it("EC-FND-09 unsupported regex constructs report an error, no freeze", async () => {
    const e = ed(p(t("aaa")));
    await e.search.engine.preloadRegex();
    const back = e.search.setQuery({ term: "(a)\\1", mode: "regex" });
    expect(back.error?.code).toBe("E_INVALID_ARGUMENT");
    const look = e.search.setQuery({ term: "(?=a)a", mode: "regex" });
    expect(look.error).toBeTruthy();
  });

  it("EC-FND-10 catastrophic patterns finish quickly (linear-time engine)", async () => {
    const e = ed(p(t(`${"a".repeat(30_000)}!`)));
    await e.search.engine.preloadRegex();
    const t0 = performance.now();
    const r = e.search.setQuery({ term: "(a+)+$", mode: "regex" });
    expect(performance.now() - t0).toBeLessThan(2000);
    expect(r.error).toBeUndefined();
    expect(r.total).toBe(0);
  });

  it("EC-FND-11 zero-length matches are ignored", async () => {
    const e = ed(p(t("abc")));
    await e.search.engine.preloadRegex();
    expect(e.search.setQuery({ term: "x*", mode: "regex" }).total).toBe(0);
  });

  it("wildcard mode and regex groups", async () => {
    const e = ed(p(t("color colour colr")));
    expect(texts(e, { term: "colo*r", mode: "wildcard" })).toEqual(["color", "colour"]);
    await e.search.engine.preloadRegex();
    const r = e.search.setQuery({ term: "(c)olo(u?)r", mode: "regex" });
    expect(r.matches.map((m) => m.groups)).toEqual([
      ["c", ""],
      ["c", "u"],
    ]);
  });

  it("scopes: selection range, block, within", () => {
    const e = ed(p(t("x one x")), p(t("x two x")));
    const [a, b] = e.blocks.list();
    expect(e.search.setQuery({ term: "x", scope: { block: a?.id as never } }).total).toBe(2);
    expect(e.search.setQuery({ term: "x", scope: { within: b?.id as never } }).total).toBe(2);
    expect(e.search.setQuery({ term: "x", scope: { range: { from: 1, to: 4 } } }).total).toBe(1);
  });

  it("include.code=false skips code blocks", () => {
    const e = ed(p(t("let x")), { type: "codeBlock", content: [t("let y")] });
    expect(e.search.setQuery({ term: "let" }).total).toBe(2);
    expect(e.search.setQuery({ term: "let", include: { code: false } }).total).toBe(1);
  });

  it("async search matches sync and honors abort", async () => {
    const e = ed(p(t("needle in haystack needle")));
    const eng = createSearchEngine();
    const a = await eng.searchAsync(e.tiptap.state.doc, { term: "needle" });
    expect(a.total).toBe(2);
    const ac = new AbortController();
    ac.abort();
    await expect(
      eng.searchAsync(e.tiptap.state.doc, { term: "needle" }, { signal: ac.signal }),
    ).rejects.toThrow(/aborted/i);
  });

  it("oracle: literal search equals naive scan on random Latin/Arabic/CJK corpora", () => {
    const alphabet = ["a", "b", "A", "é", "e", "م", "ح", "ا", "أ", "中", "文", " ", "ß", "s"];
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom(...alphabet), { minLength: 1, maxLength: 60 }),
        fc.array(fc.constantFrom(...alphabet), { minLength: 1, maxLength: 3 }),
        (chars, termChars) => {
          const text = chars.join("");
          const term = termChars.join("");
          if (text.trim() === "" || term.trim() === "") return true;
          const e = createEditor({ content: docOf(p(t(text))) });
          const got = e.search
            .setQuery({ term, caseSensitive: true, ignoreDiacritics: false, arabicFolding: "off" })
            .matches.map((m) => m.from);
          const want: number[] = [];
          for (let i = text.indexOf(term); i >= 0; i = text.indexOf(term, i + term.length))
            want.push(i + 1);
          e.destroy();
          return JSON.stringify(got) === JSON.stringify(want);
        },
      ),
      { numRuns: 200 },
    );
  });
});

describe("search: navigation", () => {
  it("EC-FND-21 wraps and reports it; current starts at/after the caret", () => {
    const e = ed(p(t("a b a b a")));
    e.selection.set(4, 4);
    e.search.setQuery({ term: "a" });
    expect(e.search.current).toBe(1);
    expect(e.search.next()).toEqual({ index: 2, wrapped: false });
    expect(e.search.next()).toEqual({ index: 0, wrapped: true });
    expect(e.search.prev()).toEqual({ index: 2, wrapped: true });
    expect(e.selection.get().text).toBe("a");
  });
});

describe("search: replace", () => {
  it("EC-FND-12 templates substitute captures, named groups, $$ and \\n", async () => {
    const e = ed(p(t("foo-12 bar-7")));
    await e.search.engine.preloadRegex();
    e.search.setQuery({ term: "(?P<w>[a-z]+)-(\\d+)", mode: "regex" });
    e.search.setReplacement({ text: "$2:$1 [$<w>] $$ \\n", mode: "template" });
    const r = e.search.replaceAll();
    expect(r.replaced).toBe(2);
    expect(e.getText()).toBe("12:foo [foo] $ \n 7:bar [bar] $ \n");
  });

  it("EC-FND-13 preserve case", () => {
    const e = ed(p(t("Cat CAT cat")));
    e.search.setQuery({ term: "cat" });
    e.search.setReplacement({ text: "dog", preserveCase: true });
    e.search.replaceAll();
    expect(e.getText()).toBe("Dog DOG dog");
  });

  it("EC-FND-01/35 replacement inherits the first character's marks", () => {
    const e = ed(
      p(t("see "), t("the link", [{ type: "link", attrs: { href: "https://a.dev" } }]), t(" now")),
    );
    e.search.setQuery({ term: "the link" });
    e.search.setReplacement({ text: "docs" });
    e.search.replaceAll();
    expect(e.getHTML()).toContain('<a href="https://a.dev"');
    expect(e.getText()).toBe("see docs now");
  });

  it("EC-FND-15 replace-all is ONE transaction and ONE undo step; ids stay valid", () => {
    const e = ed(p(t("a a a")), p(t("a")), p(t("b a")));
    const before = e.getText();
    let docChanges = 0;
    e.tiptap.on("transaction", ({ transaction }) => {
      if (transaction.docChanged) docChanges++;
    });
    e.search.setQuery({ term: "a", mode: "wholeWord" });
    e.search.setReplacement({ text: "xyz" });
    const report = e.search.replaceAll();
    expect(report.replaced).toBe(5);
    expect(docChanges).toBe(1);
    expect(e.getText()).toBe("xyz xyz xyz\n\nxyz\n\nb xyz");
    expect(e.commands.undo()).toBe(true);
    expect(e.getText()).toBe(before);
    const ids = e.blocks.list().map((b) => b.id);
    expect(new Set(ids).size).toBe(3);
  });

  it("EC-FND-15 10k matches over 50k blocks replace quickly in one step", () => {
    const blocks = Array.from({ length: 50_000 }, (_, i) =>
      p(t(i % 5 === 0 ? `row ${i} x x` : `row ${i}`)),
    );
    const e = createEditor({ content: docOf(...blocks) });
    e.search.setQuery({ term: "x", mode: "wholeWord" });
    expect(e.search.results().total).toBe(20_000);
    e.search.setReplacement({ text: "yy" });
    const t0 = performance.now();
    const rep = e.search.replaceAll();
    const ms = performance.now() - t0;
    expect(rep.replaced).toBe(20_000);
    expect(ms).toBeLessThan(8000);
    expect(e.search.setQuery({ term: "x", mode: "wholeWord" }).total).toBe(0);
    e.destroy();
  }, 60_000);

  it("EC-FND-14 replace-one re-scans so a stale range is never edited", () => {
    const e = ed(p(t("one two one")));
    e.search.setQuery({ term: "one" });
    e.search.setReplacement({ text: "1" });
    e.blocks.update(e.blocks.list()[0]?.id as never, { text: "zero one two one" });
    const r = e.search.replaceCurrent();
    expect(r.replaced).toBe(1);
    expect(e.getText()).toMatch(/zero (1|one) two (1|one)/);
    expect(e.getText().split("one").length - 1).toBe(1);
  });

  it("EC-FND-17 skips atoms and code (reported, never silent)", () => {
    const e = ed(p(t("x "), { type: "hardBreak" }, t("x")), {
      type: "codeBlock",
      content: [t("x")],
    });
    e.search.setQuery({ term: "x" });
    e.search.setReplacement({ text: "y" });
    const r = e.search.replaceAll();
    expect(r.replaced).toBe(2);
    expect(r.skipped.map((s) => s.reason)).toEqual(["code"]);
  });

  it("EC-FND-25 replace is refused outside edit mode; find still works", () => {
    const e = createEditor({ content: docOf(p(t("aa"))), mode: "readOnly" });
    expect(e.search.setQuery({ term: "a" }).total).toBe(2);
    expect(() => e.search.replaceAll()).toThrow(/mode/);
  });

  it("EC-FND-34 text index is shared by unchanged blocks (no full rebuild per edit)", () => {
    const blocks = Array.from({ length: 5000 }, (_, i) => p(t(`row ${i}`)));
    const e = createEditor({ content: docOf(...blocks) });
    e.search.setQuery({ term: "row 4999" });
    e.blocks.update(e.blocks.list()[0]?.id as never, { text: "changed" });
    const t0 = performance.now();
    const r = e.search.results();
    expect(r.total).toBe(1);
    expect(performance.now() - t0).toBeLessThan(200);
    e.destroy();
  });
});
