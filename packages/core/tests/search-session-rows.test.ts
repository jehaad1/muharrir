// @vitest-environment jsdom
import { generateDoc, median } from "@muharrir/testing";
import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isToggleOpen, setToggleOpen } from "../src/features/toggle/state.ts";
import {
  build,
  createEditor,
  createSearchEngine,
  type JSONObject,
  type Match,
  type MuharrirEditor,
  toSearchText,
} from "../src/index.ts";

const T = build.text;
const open: MuharrirEditor[] = [];
function mk(content: JSONObject, mode?: "readOnly"): MuharrirEditor {
  const e = createEditor({ preset: "blocks", content, ...(mode ? { mode } : {}) });
  const el = document.createElement("div");
  document.body.append(el);
  e.mount(el);
  open.push(e);
  return e;
}
afterEach(() => {
  for (const e of open.splice(0)) e.destroy();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

const key = (m: Match): string => `${m.blockId}:${m.offset}:${m.from}:${m.to}:${m.text}`;
const hiddenToggle = (text: string, open = false): JSONObject =>
  build.node(
    "toggle",
    { open, id: "togtogtogtog" },
    build.node("toggleSummary", {}, T("summary")),
    build.node("toggleContent", {}, build.node("paragraph", { id: "deepdeepdeep" }, T(text))),
  );
const isOpen = (e: MuharrirEditor): boolean => {
  let open = false;
  e.tiptap.state.doc.descendants((node) => {
    if (node.type.name === "toggle") open = isToggleOpen(e.tiptap.state, node);
    return !node.isTextblock;
  });
  return open;
};
const inHidden = (e: MuharrirEditor): boolean =>
  e.tiptap.state.selection.$from.parent.attrs["id"] === "deepdeepdeep";

describe("EC-FND-18 · matches inside closed toggles", () => {
  const doc = (): JSONObject =>
    build.doc(
      build.p(T("a needle here")),
      hiddenToggle("hidden needle"),
      build.p(T("last needle")),
    );

  it("they are counted, navigating to one opens the toggle and selects the hit, and replace-all reaches them", () => {
    const e = mk(doc());
    const r = e.search.setQuery({ term: "needle" });
    expect(r.total).toBe(3);
    expect(isOpen(e)).toBe(false);
    e.search.goTo(1);
    expect(isOpen(e)).toBe(true);
    expect(inHidden(e)).toBe(true);
    expect(
      e.tiptap.state.doc.textBetween(e.tiptap.state.selection.from, e.tiptap.state.selection.to),
    ).toBe("needle");
    e.search.setReplacement({
      text: "pin",
      mode: "literal",
      preserveCase: false,
      inheritMarks: "first",
    });
    expect(e.search.replaceAll().replaced).toBe(3);
    expect(e.getText()).not.toContain("needle");
    e.commands.undo();
    expect(e.getText().match(/needle/g)).toHaveLength(3); // one undo step for all three
  });

  it("closing the session hides again what a hit revealed, unless the selection is still inside it", () => {
    const e = mk(doc());
    e.search.setQuery({ term: "needle" });
    e.search.goTo(1);
    expect(isOpen(e)).toBe(true);
    e.search.goTo(2); // moves on to a visible hit; the revealed toggle stays open while the session lives
    expect(isOpen(e)).toBe(true);
    e.search.clear();
    expect(isOpen(e)).toBe(false);

    e.search.setQuery({ term: "needle" });
    e.search.goTo(1);
    e.search.clear(); // the selection is inside the toggle: closing the bar keeps the match selected (EC-FND-26)
    expect(isOpen(e)).toBe(true);
    expect(inHidden(e)).toBe(true);
  });

  it("a toggle the user opened is never closed by the restore", () => {
    const e = mk(build.doc(hiddenToggle("hidden needle"), build.p(T("tail"))));
    const { state } = e.tiptap;
    e.tiptap.view.dispatch(setToggleOpen(state, state.tr, 0, true)); // the chevron click
    expect(isOpen(e)).toBe(true);
    e.search.setQuery({ term: "needle" });
    e.search.goTo(0);
    e.selection.set(e.tiptap.state.doc.content.size - 1);
    e.search.clear();
    expect(isOpen(e)).toBe(true);
  });

  it("a toggle the user closes after a hit revealed it stays closed (it became the user's)", () => {
    const e = mk(build.doc(hiddenToggle("hidden needle"), build.p(T("tail"))));
    e.search.setQuery({ term: "needle" });
    e.search.goTo(0);
    expect(isOpen(e)).toBe(true);
    e.selection.set(e.tiptap.state.doc.content.size - 1);
    const { state } = e.tiptap;
    e.tiptap.view.dispatch(setToggleOpen(state, state.tr, 0, false));
    e.tiptap.view.dispatch(setToggleOpen(e.tiptap.state, e.tiptap.state.tr, 0, true)); // user reopens
    e.search.clear();
    expect(isOpen(e)).toBe(true); // reopened by the user: not restored
  });
});

describe("EC-FND-20 · a range scope follows its text", () => {
  const doc = (): JSONObject =>
    build.doc(build.p(T("aa one")), build.p(T("bb aa two")), build.p(T("cc aa")));
  const rangeOf = (e: MuharrirEditor): { from: number; to: number } => {
    const d = e.tiptap.state.doc;
    return { from: d.child(0).nodeSize, to: d.content.size };
  };

  it("typing before the range does not slide it onto other text", () => {
    const e = mk(doc());
    expect(e.search.setQuery({ term: "aa", scope: { range: rangeOf(e) } }).total).toBe(2);
    e.selection.set(2);
    e.tiptap.commands.insertContent("aa aa aa aa ");
    expect(e.search.results().total).toBe(2);
    expect(e.search.results().matches.every((m) => m.text === "aa")).toBe(true);
    const texts = e.search
      .results()
      .matches.map((m) => e.tiptap.state.doc.textBetween(m.from - 3, m.to));
    expect(texts[0]).toContain("bb");
    expect(texts[1]).toContain("cc");
  });

  it("typing inside the range keeps its end, and a selection change never widens it", () => {
    const e = mk(doc());
    e.search.setQuery({ term: "aa", scope: { range: rangeOf(e) } });
    e.selection.set(e.tiptap.state.doc.child(0).nodeSize + 2);
    e.tiptap.commands.insertContent("aa ");
    expect(e.search.results().total).toBe(3);
    e.selection.set(1); // the caret is outside the range now; the scope is what it was
    e.selection.set(3);
    expect(e.search.results().total).toBe(3);
    expect(
      e.search.results().matches.every((m) => m.from > e.tiptap.state.doc.child(0).nodeSize),
    ).toBe(true);
  });
});

describe("EC-FND-22 · typing while a session is active", () => {
  const word = fc.constantFrom("ab", "ba", "a", "b", "abab", " ", "é", "AB");
  const op = fc.record({
    kind: fc.constantFrom("insert", "delete", "split", "join", "remove-block", "add-block"),
    at: fc.nat(1000),
    len: fc.integer({ min: 1, max: 6 }),
    text: word,
  });

  it("the incremental refresh equals a full scan after every random edit (insert, delete, split, join, block add/remove)", () => {
    fc.assert(
      fc.property(
        fc.array(op, { minLength: 1, maxLength: 25 }),
        fc.constantFrom("ab", "b a", "é"),
        (ops, term) => {
          const e = mk(
            build.doc(
              build.p(T("ab ba abab")),
              build.node("bulletList", {}, build.node("listItem", {}, build.p(T("a b ab")))),
              hiddenToggle("ab ab"),
              build.p(T("ABab é")),
            ),
          );
          const full = createSearchEngine();
          e.search.setQuery({ term });
          for (const o of ops) {
            const { state } = e.tiptap;
            const size = state.doc.content.size;
            const pos = 1 + (o.at % Math.max(1, size - 1));
            const $ = state.doc.resolve(Math.min(pos, size));
            let tr = state.tr;
            try {
              if (o.kind === "insert" && $.parent.inlineContent) tr = tr.insertText(o.text, pos);
              else if (o.kind === "delete") tr = tr.delete(pos, Math.min(size, pos + o.len));
              else if (o.kind === "split" && $.parent.inlineContent) tr = tr.split(pos);
              else if (o.kind === "join") tr = tr.join(pos);
              else if (o.kind === "remove-block" && $.depth > 0)
                tr = tr.delete($.before(1), $.after(1));
              else if (o.kind === "add-block")
                tr = tr.insert(
                  $.depth > 0 ? $.after(1) : pos,
                  state.schema.nodeFromJSON(build.p(T(o.text))),
                );
            } catch {
              continue; // an impossible edit at this position: skip it
            }
            if (!tr.docChanged || !e.tiptap.view.dispatch) continue;
            e.tiptap.view.dispatch(tr);
            const expected = full.search(e.tiptap.state.doc, { term }).matches.map(key);
            expect(e.search.results().matches.map(key)).toEqual(expected);
          }
          e.destroy();
        },
      ),
      { numRuns: 60 },
    );
  }, 120_000);

  it("a keystroke does not rescan the document: refreshing is a small fraction of a full scan at 20k blocks", () => {
    const e = mk(generateDoc({ blocks: 20_000, seed: 7, mix: "plain" }));
    e.search.setQuery({ term: "keyboard" });
    expect(e.search.results().total).toBeGreaterThan(100);
    e.selection.set(4);
    const full = createSearchEngine();
    const incremental: number[] = [];
    const scanning: number[] = [];
    for (let i = 0; i < 9; i++) {
      e.tiptap.commands.insertContent("x");
      let t0 = performance.now();
      e.search.results();
      incremental.push(performance.now() - t0);
      t0 = performance.now();
      full.search(e.tiptap.state.doc, { term: "keyboard" });
      scanning.push(performance.now() - t0);
    }
    // Same process, same load: the ratio is what matters (a keystroke costs the edit, not the document).
    expect(median(incremental) / median(scanning)).toBeLessThan(0.25);
    expect(e.search.results().matches.map(key)).toEqual(
      full.search(e.tiptap.state.doc, { term: "keyboard" }).matches.map(key),
    );
  }, 60_000);
});

describe("EC-FND-31 · toSearchText agrees with the editor's search", () => {
  const golden: ReadonlyArray<readonly [string, string]> = [
    ["Café", "cafe"],
    ["CAFÉ", "cafe"],
    ["café", "cafe"],
    ["أَحْمَد", "احمد"],
    ["إسلام", "اسلام"],
    ["مُحَمَّد", "محمد"],
    ["كتـــاب", "كتاب"],
    ["ﬁsh", "fish"],
    ["Ａｂｃ", "abc"],
    ["", ""],
  ];
  it.each(golden)("golden vector %j → %j", (input, expected) => {
    expect(toSearchText(input)).toBe(expected);
  });

  it("options change the folding the same way they do in a query (case-sensitive, accents significant, loose Arabic)", () => {
    expect(toSearchText("Café", { caseSensitive: true, ignoreDiacritics: false })).toBe("Café");
    expect(toSearchText("مدرسة", { arabicFolding: "loose" })).toBe("مدرسه");
    expect(toSearchText("مدرسة", { arabicFolding: "standard" })).toBe("مدرسة");
    expect(toSearchText("I", { locale: "tr" })).toBe("ı");
  });

  it("whatever the editor finds, a string index built with toSearchText finds too", () => {
    const alphabet = ["a", "A", "é", "é", "b", " ", "أ", "ا", "َ", "ك", "ک", "ـ", "ﬁ", "Ｂ"];
    fc.assert(
      fc.property(
        fc
          .array(fc.constantFrom(...alphabet), { minLength: 1, maxLength: 14 })
          .map((a) => a.join("")),
        fc
          .array(fc.constantFrom(...alphabet), { minLength: 1, maxLength: 3 })
          .map((a) => a.join("")),
        (text, term) => {
          const engine = createSearchEngine();
          const doc = build.doc(build.p(T(text)));
          const e = createEditor({ content: doc });
          const found = engine.search(e.tiptap.state.doc, { term }).total > 0;
          e.destroy();
          if (found) expect(toSearchText(text)).toContain(toSearchText(term));
        },
      ),
      { numRuns: 300 },
    );
  });
});

describe("EC-FND-30 · search terms are never persisted", () => {
  it("searching, navigating and replacing write nothing to web storage, and no history API exists to leak", () => {
    const local = vi.spyOn(Storage.prototype, "setItem");
    const e = mk(build.doc(build.p(T("secret-term and secret-term"))));
    e.search.setQuery({ term: "secret-term" });
    e.search.next();
    e.search.setReplacement({
      text: "x",
      mode: "literal",
      preserveCase: false,
      inheritMarks: "first",
    });
    e.search.replaceAll();
    e.search.clear();
    expect(local).not.toHaveBeenCalled();
    expect(Object.keys(e.search)).not.toContain("history");
    expect(JSON.stringify(e.diagnostics.exportLog())).not.toContain("secret-term");
  });
});

describe("EC-FND-32 · deep link #blockId?hl=term", () => {
  const doc = (): JSONObject =>
    build.doc(
      build.p(T("a needle at the top")),
      hiddenToggle("deep needle inside"),
      build.node("paragraph", { id: "targettarget" }, T("the needle you wanted")),
    );

  it("selects the first hit inside the linked block, opens what hides it and starts a find session", () => {
    const e = mk(doc());
    expect(e.search.openLink("#deepdeepdeep?hl=needle")).toEqual({ found: true, matches: 3 });
    expect(isOpen(e)).toBe(true);
    expect(inHidden(e)).toBe(true);
    const sel = e.tiptap.state.selection;
    expect(e.tiptap.state.doc.textBetween(sel.from, sel.to)).toBe("needle");
    expect(e.search.query?.term).toBe("needle");
    expect(e.search.results().total).toBe(3);
  });

  it("works in a read-only editor and changes no content", () => {
    const e = mk(doc(), "readOnly");
    const before = JSON.stringify(e.getJSON());
    expect(e.search.openLink("#targettarget?hl=needle").found).toBe(true);
    expect(e.tiptap.state.selection.$from.parent.attrs["id"]).toBe("targettarget");
    expect(JSON.stringify(e.getJSON())).toBe(before);
  });

  it("an unknown block or a malformed link says so and changes nothing", () => {
    const e = mk(doc());
    const sel = e.tiptap.state.selection.from;
    expect(e.search.openLink("#nosuchblock?hl=needle")).toEqual({ found: false, matches: 0 });
    expect(e.search.openLink("#%E0%A4%A?hl=x")).toEqual({ found: false, matches: 0 });
    expect(e.search.openLink("#")).toEqual({ found: false, matches: 0 });
    expect(e.search.query).toBeNull();
    expect(e.tiptap.state.selection.from).toBe(sel);
  });

  it("a block link without a term just goes to the block; a term with no hit there still lands on the block", () => {
    const e = mk(doc());
    expect(e.search.openLink("#targettarget")).toEqual({ found: true, matches: 0 });
    expect(e.tiptap.state.selection.$from.parent.attrs["id"]).toBe("targettarget");
    expect(e.search.openLink("#targettarget?hl=absent")).toEqual({ found: true, matches: 0 });
    expect(e.tiptap.state.selection.$from.parent.attrs["id"]).toBe("targettarget");
  });

  it("the term is URI-decoded", () => {
    const e = mk(build.doc(build.node("paragraph", { id: "arabicarabic" }, T("مرحبا بالعالم"))));
    expect(e.search.openLink(`#arabicarabic?hl=${encodeURIComponent("بالعالم")}`).found).toBe(true);
    const sel = e.tiptap.state.selection;
    expect(e.tiptap.state.doc.textBetween(sel.from, sel.to)).toBe("بالعالم");
  });
});
