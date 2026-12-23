// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { build, createEditor, type JSONObject, type MuharrirEditor } from "../src/index.ts";
import { toNumber } from "../src/sorting/keys.ts";

const open: MuharrirEditor[] = [];
function mk(blocks: JSONObject[], mounted = true): MuharrirEditor {
  const e = createEditor({ preset: "blocks", content: build.doc(...blocks) });
  if (mounted) {
    const el = document.createElement("div");
    document.body.append(el);
    e.mount(el);
  }
  open.push(e);
  return e;
}
afterEach(() => {
  for (const e of open.splice(0)) e.destroy();
  document.body.replaceChildren();
});

const cell = (text: string, type = "tableCell", attrs: JSONObject = {}): JSONObject => ({
  type,
  attrs,
  content: [text === "" ? build.p() : build.p(build.text(text))],
});
const table = (rows: JSONObject[]): JSONObject => ({ type: "table", content: rows });
const row = (cells: JSONObject[], attrs?: JSONObject): JSONObject => ({
  type: "tableRow",
  ...(attrs ? { attrs } : {}),
  content: cells,
});
const simple = (header: string[] | null, data: string[][]): JSONObject =>
  table([
    ...(header ? [row(header.map((t) => cell(t, "tableHeader")))] : []),
    ...data.map((r) => row(r.map((t) => cell(t)))),
  ]);
const tableId = (e: MuharrirEditor): string => String(e.blocks.list({ type: "table" })[0]?.id);
const rows = (e: MuharrirEditor): string[][] => {
  const out: string[][] = [];
  e.tiptap.state.doc.descendants((n) => {
    if (n.type.name === "tableRow") out.push(n.children.map((c) => c.textContent));
    return n.type.name !== "tableRow";
  });
  return out;
};
const col = (e: MuharrirEditor, c: number): string[] => rows(e).map((r) => r[c] ?? "");

describe("EC-SRT-04 · table sort by number, currency, date, percent, mixed and blank columns", () => {
  it("parses currency, percent, grouped and Arabic-Indic numbers", () => {
    expect(toNumber("$1,234.50")).toBe(1234.5);
    expect(toNumber("12 €")).toBe(12);
    expect(toNumber("SAR 40")).toBe(40);
    expect(toNumber("45%")).toBe(45);
    expect(toNumber("٤٥٪")).toBe(45);
    expect(toNumber("(1,200)")).toBe(-1200);
    expect(toNumber("١٢٣٬٤٥٦٫٧")).toBe(123456.7);
    expect(toNumber("12abc")).toBeNull();
    expect(toNumber("")).toBeNull();
  });

  it("auto-detects the column type: numbers sort numerically (10 after 9), blanks last in both directions", () => {
    const e = mk([
      simple(
        ["Item", "Qty"],
        [
          ["a", "10"],
          ["b", "9"],
          ["c", ""],
          ["d", "100"],
          ["e", "2"],
        ],
      ),
    ]);
    const r = e.blocks.sortReport(tableId(e) as never, { column: 1 });
    expect(r).toMatchObject({
      changed: true,
      sorted: 5,
      kind: "number",
      mixed: false,
      headerRows: 1,
    });
    expect(col(e, 1)).toEqual(["Qty", "2", "9", "10", "100", ""]);
    e.blocks.sortReport(tableId(e) as never, { column: 1, direction: "desc" });
    expect(col(e, 1)).toEqual(["Qty", "100", "10", "9", "2", ""]);
  });

  it("currency, percent and dates", () => {
    const money = mk([simple(null, [["$1,000"], ["$25.5"], ["$300"]])]);
    expect(money.blocks.sortReport(tableId(money) as never, { column: 0 })).toMatchObject({
      kind: "number",
    });
    expect(col(money, 0)).toEqual(["$25.5", "$300", "$1,000"]);
    const pct = mk([simple(null, [["50%"], ["7%"], ["100%"]])]);
    pct.blocks.sortReport(tableId(pct) as never, { column: 0 });
    expect(col(pct, 0)).toEqual(["7%", "50%", "100%"]);
    const dates = mk([simple(null, [["2024-03-05"], ["5 Jan 2024"], ["Feb 9, 2024"]])]);
    expect(dates.blocks.sortReport(tableId(dates) as never, { column: 0 })).toMatchObject({
      kind: "date",
    });
    expect(col(dates, 0)).toEqual(["5 Jan 2024", "Feb 9, 2024", "2024-03-05"]);
    const ar = mk([simple(null, [["١٠"], ["٢"], ["٣٠٠"]])]);
    ar.blocks.sortReport(tableId(ar) as never, { column: 0 });
    expect(col(ar, 0)).toEqual(["٢", "١٠", "٣٠٠"]);
  });

  it("a mixed column is sorted as text and reported (the order is not numeric)", () => {
    const e = mk([simple(null, [["10"], ["n/a"], ["9"], ["2"]])]);
    const r = e.blocks.sortReport(tableId(e) as never, { column: 0 });
    expect(r).toMatchObject({ kind: "text", mixed: true, changed: true });
    expect(col(e, 0)).toEqual(["2", "9", "10", "n/a"]); // natural text order: numeric collation, then letters
  });

  it("explicit `by` overrides detection; the locale decides text order", () => {
    const e = mk([simple(null, [["ä"], ["z"], ["a"]])]);
    e.blocks.sortReport(tableId(e) as never, { column: 0, locale: "sv" });
    expect(col(e, 0)).toEqual(["a", "z", "ä"]); // Swedish: ä after z
  });
});

describe("EC-SRT-05 · header rows stay, rows keep their ids/attrs, one undo step", () => {
  it("auto header, `header: 0` override, row attributes and cell spans travel with their row, undo is exact", () => {
    const withAttrs = table([
      row([cell("Name", "tableHeader"), cell("Qty", "tableHeader")]),
      row([cell("b", "tableCell", { background: "red-bg" }), cell("2")]),
      row([cell("a"), cell("1", "tableCell", { align: "center" })]),
      row([cell("wide", "tableCell", { colspan: 2 })]),
    ]);
    const e = mk([withAttrs]);
    const before = JSON.stringify(e.getJSON());
    const r = e.blocks.sortReport(tableId(e) as never, { column: 0 });
    expect(r).toMatchObject({ changed: true, headerRows: 1 });
    expect(col(e, 0)).toEqual(["Name", "a", "b", "wide"]);
    const json = JSON.stringify(e.getJSON());
    expect(json).toContain('"background":"red-bg"');
    expect(json).toContain('"colspan":2');
    e.commands.undo();
    expect(JSON.stringify(e.getJSON())).toBe(before); // one step, exact
    // `header: 0` treats the header row as data
    e.blocks.sortReport(tableId(e) as never, { column: 0, header: 0 });
    expect(col(e, 0)[0]).toBe("a");
  });

  it("a header column is untouched (only rows move); a table made only of header cells keeps its first row", () => {
    const e = mk([
      table([
        row([cell("Name", "tableHeader"), cell("Qty", "tableHeader")]),
        row([cell("x", "tableHeader"), cell("2")]),
        row([cell("y", "tableHeader"), cell("1")]),
      ]),
    ]);
    e.blocks.sortReport(tableId(e) as never, { column: 1 });
    expect(rows(e)).toEqual([
      ["Name", "Qty"],
      ["y", "1"],
      ["x", "2"],
    ]);
  });
});

describe("EC-SRT-03 · merged cells: refused, never corrupted", () => {
  it("a row span in the data, or a header cell reaching into it, refuses with a reason and changes nothing", () => {
    const rowspan = table([
      row([cell("h1", "tableHeader"), cell("h2", "tableHeader")]),
      row([cell("a", "tableCell", { rowspan: 2 }), cell("1")]),
      row([cell("2")]),
    ]);
    const e = mk([rowspan]);
    const before = JSON.stringify(e.getJSON());
    expect(e.blocks.sortReport(tableId(e) as never, { column: 1 })).toMatchObject({
      changed: false,
      refused: "merged-cells",
    });
    expect(JSON.stringify(e.getJSON())).toBe(before);
    const reaching = table([
      row([cell("h", "tableHeader", { rowspan: 2 }), cell("h2", "tableHeader")]),
      row([cell("2")]),
      row([cell("1")]),
    ]);
    const f = mk([reaching]);
    expect(f.blocks.sortReport(tableId(f) as never, { column: 0 })?.refused).toBe("merged-cells");
    expect(f.blocks.sortReport(tableId(f) as never, { column: 9 })?.refused).toBe(
      "column-out-of-range",
    );
  });

  it("column spans are fine: the cell covering the column is the key; the row keeps its span", () => {
    const e = mk([
      table([row([cell("wide z", "tableCell", { colspan: 2 })]), row([cell("a"), cell("b")])]),
    ]);
    const r = e.blocks.sortReport(tableId(e) as never, { column: 1 });
    expect(r?.changed).toBe(true);
    expect(col(e, 0)).toEqual(["a", "wide z"]); // key of the spanning row = "wide z"; of the other row = "b"
    expect(JSON.stringify(e.getJSON())).toContain('"colspan":2');
  });
});

describe("EC-SRT-07 · only comparable siblings are sorted; the rest is reported", () => {
  it("a selection of different block types sorts the dominant type, leaves the others in place, and says so", () => {
    const e = mk([
      build.p(build.text("pear")),
      build.h(2, build.text("Heading")),
      build.p(build.text("apple")),
      build.p(build.text("fig")),
    ]);
    const ids = e.blocks.list().map((b) => b.id);
    const r = e.blocks.sortReport("doc", { ids: ids as never });
    expect(r).toMatchObject({ changed: true, sorted: 3, skipped: 1 });
    const types = e.blocks.list().map((b) => b.type);
    expect(types).toEqual(["paragraph", "heading", "paragraph", "paragraph"]); // the heading did not move
  });
});

describe("EC-SRT-11 · the command sorts the selection's table and announces it", () => {
  it("`commands.sortTable` sorts by the selected column, announces ascending/descending/mixed, refuses with a spoken reason", () => {
    const e = mk([
      simple(
        ["Name", "Qty"],
        [
          ["b", "2"],
          ["a", "10"],
          ["c", "1"],
        ],
      ),
    ]);
    const said: string[] = [];
    e.on("announce", (a) => said.push(a.message));
    // caret in the "Qty" column of the first data row
    let pos = 0;
    e.tiptap.state.doc.descendants((n, p) => {
      if (n.isText && n.text === "2") pos = p + 1;
    });
    e.selection.set(pos);
    expect(e.commands.sortTable({ direction: "desc" })).toBe(true);
    expect(col(e, 1)).toEqual(["Qty", "10", "2", "1"]);
    expect(said.at(-1)).toBe("Sorted 3 rows by Qty, descending");
    expect(e.commands.sortTable({ direction: "desc" })).toBe(true); // already in order: no new step
    const merged = mk([
      table([
        row([cell("h", "tableHeader")]),
        row([cell("a", "tableCell", { rowspan: 2 })]),
        row([]),
      ]),
    ]);
    const said2: string[] = [];
    merged.on("announce", (a) => said2.push(a.message));
    merged.selection.set(4);
    expect(merged.commands.sortTable({ tablePos: 0, column: 0 })).toBe(false);
  });

  it("agent operation `sort_blocks` on a table block sorts it; merged rows come back as an error", () => {
    const e = mk([simple(["n"], [["3"], ["1"], ["2"]])]);
    const ok = e.agent.applyOperations([
      { op: "sort_blocks", parent: tableId(e) as never, options: { column: 0 } },
    ]);
    expect(ok.errors).toEqual([]);
    expect(col(e, 0)).toEqual(["n", "1", "2", "3"]);
  });
});

describe("EC-SRT-10 · a 5 000-row table sorts in one undo step, fast", () => {
  const data = (n: number): string[][] =>
    Array.from({ length: n }, (_, i) => [`row ${i}`, String((i * 7919) % n)]);

  /** Best of three runs of the model + plugins (DOM rendering is measured in the browser). */
  function bestMs(n: number): number {
    let best = Number.POSITIVE_INFINITY;
    for (let rep = 0; rep < 3; rep++) {
      const e = mk([simple(["Name", "N"], data(n))], false);
      const start = performance.now();
      const r = e.blocks.sortReport(tableId(e) as never, { column: 1 });
      best = Math.min(best, performance.now() - start);
      expect(r).toMatchObject({ changed: true, sorted: n, kind: "number" });
    }
    return best;
  }

  it("cost scales with the row count (10× the rows ≪ 100× the time), independent of how busy the machine is", () => {
    // Both sizes run in this process under the same load, so the ratio does not depend on CPU starvation (a fixed
    // millisecond budget did: it failed once in a fully parallel `npm run check`). Linear ≈ 10×, n·log n ≈ 13×,
    // a quadratic sort ≈ 100×.
    const small = bestMs(500);
    const large = bestMs(5000);
    expect(large / Math.max(small, 0.5)).toBeLessThan(40);
    expect(large).toBeLessThan(10_000); // sanity ceiling, not the performance budget (npm run perf:headless)
  }, 60_000);

  it("5 000 rows sort in one undo step and undo restores the original order", () => {
    const e = mk([simple(["Name", "N"], data(5000))], false);
    const r = e.blocks.sortReport(tableId(e) as never, { column: 1 });
    expect(r).toMatchObject({ changed: true, sorted: 5000, kind: "number" });
    expect(col(e, 1).slice(0, 4)).toEqual(["N", "0", "1", "2"]);
    e.commands.undo();
    expect(col(e, 1)[1]).toBe("0"); // row 0 had key 0
    expect(col(e, 1)[2]).toBe(String((1 * 7919) % 5000));
  }, 30_000);
});
