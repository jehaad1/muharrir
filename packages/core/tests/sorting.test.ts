import { describe, expect, it } from "vitest";
import type { JSONObject } from "../src/index.ts";
import { createEditor } from "../src/index.ts";

const t = (text: string): JSONObject => ({ type: "text", text });
const p = (text: string): JSONObject => ({ type: "paragraph", content: text ? [t(text)] : [] });
const li = (text: string, ...nested: JSONObject[]): JSONObject => ({
  type: "listItem",
  content: [p(text), ...nested],
});
const ul = (...items: JSONObject[]): JSONObject => ({ type: "bulletList", content: items });
const make = (...blocks: JSONObject[]) =>
  createEditor({ content: { type: "doc", content: blocks } });
const order = (e: ReturnType<typeof make>) =>
  e.blocks.list({ type: "paragraph" }).map((b) => b.text);

describe("sorting", () => {
  it("EC-SRT-01 sorts list items; subtrees move with parents; undo is exact", () => {
    const e = make(ul(li("b", ul(li("b2"), li("b1"))), li("a"), li("c")));
    const list = e.blocks.list({ type: "bulletList" })[0]?.id;
    expect(list).toBeTruthy();
    const before = JSON.stringify(e.getJSON({ compact: false }));
    expect(e.blocks.sort(list as never)).toBe(true);
    expect(order(e)).toEqual(["a", "b", "b2", "b1", "c"]);
    expect(e.commands.undo()).toBe(true);
    expect(JSON.stringify(e.getJSON({ compact: false }))).toBe(before);
  });

  it("EC-SRT-02 locale-aware, natural numeric, case-insensitive, descending", () => {
    const e = make(p("item 10"), p("Item 2"), p("item 1"));
    e.blocks.sort("doc");
    expect(order(e)).toEqual(["item 1", "Item 2", "item 10"]);
    e.blocks.sort("doc", { direction: "desc" });
    expect(order(e)).toEqual(["item 10", "Item 2", "item 1"]);
    const de = make(p("Zebra"), p("Äpfel"), p("Apfel"));
    de.blocks.sort("doc", { locale: "de" });
    expect(order(de)).toEqual(["Apfel", "Äpfel", "Zebra"]);
    const sv = make(p("Zebra"), p("Åsa"), p("Anna"));
    sv.blocks.sort("doc", { locale: "sv" });
    expect(order(sv)).toEqual(["Anna", "Zebra", "Åsa"]);
    const ar = make(p("ياسر"), p("أحمد"), p("بكر"));
    ar.blocks.sort("doc", { locale: "ar" });
    expect(order(ar)).toEqual(["أحمد", "بكر", "ياسر"]);
  });

  it("EC-SRT-04 auto-detects numbers (incl. Arabic-Indic digits) and dates; blanks last in both directions", () => {
    const n = make(p("10"), p(""), p("٢"), p("1,000"), p("3"));
    n.blocks.sort("doc", { by: "auto" });
    expect(order(n)).toEqual(["٢", "3", "10", "1,000", ""]);
    n.blocks.sort("doc", { by: "auto", direction: "desc" });
    expect(order(n)).toEqual(["1,000", "10", "3", "٢", ""]);
    const d = make(p("2024-03-01"), p("2023-12-31"), p("2024-01-15"));
    d.blocks.sort("doc", { by: "auto" });
    expect(order(d)).toEqual(["2023-12-31", "2024-01-15", "2024-03-01"]);
  });

  it("EC-SRT-06/07 is stable, preserves ids, and only reorders the given subset", () => {
    const e = make(p("b"), p("x1"), p("a"), p("x2"), p("c"));
    const all = e.blocks.list();
    const subset = [all[0], all[2], all[4]].map((b) => b?.id as never);
    const idsBefore = new Map(all.map((b) => [b.text, b.id]));
    e.blocks.sort("doc", { ids: subset });
    expect(order(e)).toEqual(["a", "x1", "b", "x2", "c"]);
    for (const b of e.blocks.list()) expect(idsBefore.get(b.text)).toBe(b.id);
  });

  it("returns false (no transaction) when already sorted", () => {
    const e = make(p("a"), p("b"));
    let docChanges = 0;
    e.tiptap.on("transaction", ({ transaction }) => {
      if (transaction.docChanged) docChanges++;
    });
    expect(e.blocks.sort("doc")).toBe(false);
    expect(docChanges).toBe(0);
  });

  it("EC-SRT-10 sorts 10k items in one step, fast", () => {
    const items = Array.from({ length: 10_000 }, (_, i) => li(`row ${(i * 7919) % 10_000}`));
    const e = make(ul(...items));
    const list = e.blocks.list({ type: "bulletList" })[0]?.id as never;
    const t0 = performance.now();
    expect(e.blocks.sort(list)).toBe(true);
    expect(performance.now() - t0).toBeLessThan(4000);
    const first = e.blocks
      .list({ type: "paragraph" })
      .slice(0, 3)
      .map((b) => b.text);
    expect(first).toEqual(["row 0", "row 1", "row 2"]);
    e.destroy();
  });
});
