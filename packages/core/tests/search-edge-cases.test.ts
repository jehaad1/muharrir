import { describe, expect, it } from "vitest";
import type { JSONObject } from "../src/index.ts";
import { createEditor } from "../src/index.ts";

const t = (text: string, ...marks: JSONObject[]): JSONObject => ({
  type: "text",
  text,
  ...(marks.length > 0 ? { marks } : {}),
});
const p = (...inline: JSONObject[]): JSONObject => ({ type: "paragraph", content: inline });
const ed = (blocks: JSONObject[], limits?: { maxCharacters: number }) =>
  createEditor({ content: { type: "doc", content: blocks }, ...(limits ? { limits } : {}) });

describe("EC-FND-07 · grapheme clusters", () => {
  const text = "x 👨‍👩‍👧 y 🇸🇦 z 👍🏽 w é";

  it("a match never splits a ZWJ family, a flag or a skin-tone sequence", () => {
    const e = ed([p(t(text))]);
    for (const part of ["👨", "👩", "👧", "🇸", "🇦", "👍", "🏽"]) {
      expect(e.search.setQuery({ term: part }).total, part).toBe(0);
    }
    e.destroy();
  });

  it("the whole cluster is found as one match", () => {
    const e = ed([p(t(text))]);
    for (const whole of ["👨‍👩‍👧", "🇸🇦", "👍🏽"]) {
      expect(e.search.setQuery({ term: whole }).matches.map((m) => m.text)).toEqual([whole]);
    }
    e.destroy();
  });

  it("a base letter matches its decomposed accent only while diacritics are ignored", () => {
    const e = ed([p(t("café"))]);
    expect(e.search.setQuery({ term: "cafe" }).matches.map((m) => m.text)).toEqual(["café"]);
    expect(e.search.setQuery({ term: "cafe", ignoreDiacritics: false }).total).toBe(0);
    e.destroy();
  });

  it("plain text keeps working (fast path) and offsets stay exact", () => {
    const e = ed([p(t("alpha beta alpha"))]);
    const r = e.search.setQuery({ term: "alpha" });
    expect(r.matches.map((m) => [m.offset, m.length])).toEqual([
      [0, 5],
      [11, 5],
    ]);
    e.destroy();
  });
});

describe("EC-FND-16 · replace-all beyond the character limit", () => {
  it("refuses atomically and says so: nothing replaced, every match reported as skipped", () => {
    const e = ed([p(t("some text here and more text"))], { maxCharacters: 40 });
    e.search.setQuery({ term: "text" });
    e.search.setReplacement({ text: "x".repeat(60) });
    const before = e.getText();
    const report = e.search.replaceAll();
    expect(report.replaced).toBe(0);
    expect(report.skipped).toHaveLength(2);
    expect(report.skipped.every((s) => s.reason === "limit")).toBe(true);
    expect(e.getText()).toBe(before);
    // …and a replacement that fits still works afterward.
    e.search.setReplacement({ text: "ok" });
    expect(e.search.replaceAll().replaced).toBe(2);
    expect(e.getText()).toBe("some ok here and more ok");
    e.destroy();
  });
});

describe("EC-FND-19 · replacement keeps structure", () => {
  it("replacing inside table cells, headings and list items leaves spans and levels alone", () => {
    const cell = (text: string, attrs: JSONObject): JSONObject => ({
      type: "tableCell",
      attrs: { rowspan: 1, ...attrs },
      content: [p(t(text))],
    });
    const e = ed([
      { type: "heading", attrs: { level: 2 }, content: [t("foo heading")] },
      {
        type: "table",
        content: [
          {
            type: "tableRow",
            content: [cell("foo one", { colspan: 2 }), cell("two", { colspan: 1 })],
          },
        ],
      },
      {
        type: "bulletList",
        content: [{ type: "listItem", content: [p(t("foo item"))] }],
      },
    ]);
    e.search.setQuery({ term: "foo" });
    e.search.setReplacement({ text: "bar" });
    expect(e.search.replaceAll().replaced).toBe(3);
    const json = JSON.stringify(e.getJSON());
    expect(json).toContain('"level":2');
    expect(json).toContain('"colspan":2');
    expect(e.getText()).toContain("bar heading");
    expect(e.getText()).toContain("bar one");
    expect(e.getText()).toContain("bar item");
    e.destroy();
  });
});

describe("EC-FND-23 · very many matches", () => {
  it("is truncated at maxMatches with a flag, and navigation still works", () => {
    const e = ed([p(t("a ".repeat(500)))]);
    const r = e.search.setQuery({ term: "a", maxMatches: 100 });
    expect(r.truncated).toBe(true);
    expect(r.total).toBe(100);
    const first = e.search.next();
    expect(first.index).toBeGreaterThanOrEqual(0);
    e.search.goTo(99);
    expect(e.search.current).toBe(99);
    e.destroy();
  });
});

describe("EC-FND-35 · replacement inherits the first character's marks", () => {
  it("keeps `code` on a replaced code span and does not leak it to neighboring text", () => {
    const e = ed([p(t("run "), t("npm", { type: "code" }), t(" now"))]);
    e.search.setQuery({ term: "npm" });
    e.search.setReplacement({ text: "pnpm" });
    e.search.replaceAll();
    expect(e.getHTML()).toContain("run <code>pnpm</code> now");
    e.destroy();
  });

  it("a match starting in plain text does not pick up the following mark", () => {
    const e = ed([p(t("a "), t("b", { type: "bold" }))]);
    e.search.setQuery({ term: "a b" });
    e.search.setReplacement({ text: "z" });
    e.search.replaceAll();
    expect(e.getHTML()).not.toContain("<strong>");
    expect(e.getText()).toBe("z");
    e.destroy();
  });
});
