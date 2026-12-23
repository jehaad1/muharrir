// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import {
  build,
  createEditor,
  defineNestedEditorBlock,
  type JSONObject,
  type MuharrirEditor,
} from "../src/index.ts";

const T = build.text;
const child = (s: string): JSONObject => build.doc(build.p(T(s)));
const noteCard = defineNestedEditorBlock({ id: "noteCard", storage: { kind: "attr" } });
const synced = defineNestedEditorBlock({ id: "syncedBlock", storage: { kind: "reference" } });
const editors: MuharrirEditor[] = [];
afterEach(() => {
  for (const e of editors.splice(0)) e.destroy();
});

function mk(...cards: string[]): MuharrirEditor {
  const e = createEditor({
    preset: "blocks",
    extend: [noteCard, synced],
    content: build.doc(
      build.p(T("invoice in the page")),
      ...cards.map((c) => build.node("noteCard", { doc: child(c) } as never)),
      build.node("syncedBlock", { docId: "x", title: "invoice stored elsewhere" } as never),
    ),
  });
  e.mount(document.body.appendChild(document.createElement("div")));
  editors.push(e);
  return e;
}
const textOf = (e: MuharrirEditor): string => JSON.stringify(e.getJSON());

describe("EC-NST-22 · find and replace across islands", () => {
  it("finds hits inside attr-storage islands without mounting anything; the parent total is unchanged", async () => {
    const e = mk("first invoice and another invoice", "no hit here", "an invoice");
    await Promise.resolve();
    e.search.setQuery({ term: "invoice" });
    expect(e.search.results().total).toBe(1); // the page only
    const r = e.search.islandResults();
    expect(r.total).toBe(3);
    expect(r.islands.map((i) => i.matches.length)).toEqual([2, 1]);
    expect(r.skipped).toBe(0);
  });

  it("reference blocks are not searched (their document lives in a store)", async () => {
    const e = mk();
    await Promise.resolve();
    e.search.setQuery({ term: "stored elsewhere" });
    expect(e.search.islandResults().total).toBe(0);
  });

  it("follows the query: another term, then clearing", async () => {
    const e = mk("alpha beta");
    await Promise.resolve();
    e.search.setQuery({ term: "alpha" });
    expect(e.search.islandResults().total).toBe(1);
    e.search.setQuery({ term: "gamma" });
    expect(e.search.islandResults().total).toBe(0);
    e.search.clear();
    expect(e.search.islandResults().total).toBe(0);
  });

  it("respects case and whole-word options like the parent search", async () => {
    const e = mk("Invoice invoices INVOICE");
    await Promise.resolve();
    e.search.setQuery({ term: "invoice", caseSensitive: true });
    expect(e.search.islandResults().total).toBe(1); // only the lower-case one inside "invoices"
    e.search.setQuery({ term: "invoice", mode: "wholeWord" });
    expect(e.search.islandResults().total).toBe(2);
  });

  it("replaceAll({ islands: true }) replaces the page and the islands in one undo step; the report counts both", async () => {
    const e = mk("first invoice and another invoice", "an invoice");
    await Promise.resolve();
    e.search.setQuery({ term: "invoice" });
    e.search.setReplacement({ text: "receipt" });
    const report = e.search.replaceAll({ islands: true });
    expect(report.replaced).toBe(4);
    expect(report.islands).toBe(3);
    const json = textOf(e);
    expect(json).not.toContain("invoice in the page");
    expect(json).toContain("receipt in the page");
    expect(json).toContain("first receipt and another receipt");
    expect(json).toContain("an receipt");
    expect(json).toContain("invoice stored elsewhere"); // reference block title untouched
    e.commands.undo();
    const back = textOf(e);
    expect(back).toContain("invoice in the page");
    expect(back).toContain("first invoice and another invoice");
    expect(back).toContain("an invoice");
    expect(e.can().undo()).toBe(false); // exactly one step
  });

  it("plain replaceAll() still leaves islands alone (opt-in)", async () => {
    const e = mk("an invoice");
    await Promise.resolve();
    e.search.setQuery({ term: "invoice" });
    e.search.setReplacement({ text: "receipt" });
    const report = e.search.replaceAll();
    expect(report.replaced).toBe(1);
    expect(report.islands).toBeUndefined();
    expect(textOf(e)).toContain("an invoice");
  });

  it("islands-only matches: replaceAll({ islands: true }) works when the page has none", async () => {
    const e = createEditor({
      preset: "blocks",
      extend: [noteCard],
      content: build.doc(
        build.p(T("nothing here")),
        build.node("noteCard", { doc: child("secret code") } as never),
      ),
    });
    e.mount(document.body.appendChild(document.createElement("div")));
    editors.push(e);
    await Promise.resolve();
    e.search.setQuery({ term: "secret" });
    e.search.setReplacement({ text: "public" });
    const report = e.search.replaceAll({ islands: true });
    expect(report).toMatchObject({ replaced: 1, islands: 1 });
    expect(textOf(e)).toContain("public code");
  });

  it("goToIslandHit selects the island and asks it to reveal the hit", async () => {
    const e = mk("one invoice", "two invoice invoice");
    await Promise.resolve();
    e.search.setQuery({ term: "invoice" });
    const seen: { blockId: string | null; index: number }[] = [];
    for (const host of e.islands.list())
      host.reveal = (_q, index) => seen.push({ blockId: host.id, index });
    expect(e.search.goToIslandHit(2)).toBe(true); // second island, its second hit
    expect(seen).toHaveLength(1);
    expect(seen[0]?.index).toBe(1);
    expect(e.tiptap.state.selection.toJSON()).toMatchObject({ type: "node" });
    expect(e.search.goToIslandHit(9)).toBe(false);
  });

  it("a read-only editor refuses to replace", async () => {
    const e = mk("an invoice");
    await Promise.resolve();
    e.setMode("readOnly");
    e.search.setQuery({ term: "invoice" });
    e.search.setReplacement({ text: "receipt" });
    expect(() => e.search.replaceAll({ islands: true })).toThrow(/not available/);
  });
});
