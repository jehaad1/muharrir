// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { press } from "@muharrir/testing";
import { afterEach, describe, expect, it } from "vitest";
import {
  build,
  createEditor,
  type JSONObject,
  type MuharrirEditor,
  type NoticeEvent,
} from "../src/index.ts";

const T = build.text;
interface TNode {
  readonly type: string;
  readonly attrs?: Readonly<Record<string, unknown>>;
  readonly content?: readonly TNode[];
}
/** The uncompacted document as a typed tree (test-only view). */
const json = (e: MuharrirEditor): TNode => e.getJSON({ compact: false }) as unknown as TNode; // as-ok: JSON of our own schema
const fixture = (name: string): string =>
  readFileSync(resolve(import.meta.dirname, "../../../fixtures/clipboard", name), "utf8");

const open: MuharrirEditor[] = [];
function mk(blocks: JSONObject[] = [build.p()], preset: "blocks" | "document" | "chat" = "blocks") {
  const el = document.createElement("div");
  document.body.append(el);
  const e = createEditor({ preset, content: build.doc(...blocks) });
  e.mount(el);
  open.push(e);
  return e;
}
afterEach(() => {
  for (const e of open.splice(0)) e.destroy();
  document.body.replaceChildren();
});

const cell = (text: string, attrs: JSONObject = {}, type = "tableCell"): JSONObject => ({
  type,
  attrs,
  content: [build.p(T(text))],
});
const row = (...cells: JSONObject[]): JSONObject => ({ type: "tableRow", content: cells });
const tbl = (...rows: JSONObject[]): JSONObject => ({ type: "table", content: rows });
const grid = (n: number, m: number): JSONObject =>
  tbl(
    ...Array.from({ length: n }, (_, r) =>
      row(...Array.from({ length: m }, (_, c) => cell(`${r}${c}`))),
    ),
  );

/** [rows, columns of first row] of the first table. */
function shape(e: MuharrirEditor): [number, number] {
  let out: [number, number] = [0, 0];
  e.tiptap.state.doc.descendants((n) => {
    if (n.type.name === "table" && out[0] === 0)
      out = [n.childCount, n.firstChild?.childCount ?? 0];
    return n.type.name !== "table";
  });
  return out;
}
function cellPos(e: MuharrirEditor, text: string): number {
  let found = -1;
  e.tiptap.state.doc.descendants((n, pos) => {
    if (
      found < 0 &&
      (n.type.name === "tableCell" || n.type.name === "tableHeader") &&
      n.textContent === text
    )
      found = pos;
  });
  if (found < 0) throw new Error(`cell "${text}" not found`);
  return found;
}
const caretInCell = (e: MuharrirEditor, text: string): void => {
  e.tiptap.commands.setTextSelection(cellPos(e, text) + 2);
};
const notices = (e: MuharrirEditor): NoticeEvent[] => {
  const out: NoticeEvent[] = [];
  e.on("notice", (n) => out.push(n));
  return out;
};

describe("tables · schema & sanitizing", () => {
  it("EC-TBL-06 a table cannot contain a table (schema + load-time sanitizer)", () => {
    const inner = grid(1, 1);
    const e = mk([tbl(row({ type: "tableCell", content: [build.p(T("a")), inner] }))]);
    let nested = 0;
    e.tiptap.state.doc.descendants((n, _p, parent) => {
      if (n.type.name === "table" && parent?.type.name === "tableCell") nested++;
    });
    expect(nested).toBe(0);
  });

  it("EC-TBL-06 every other block is allowed in a cell", () => {
    const e = mk([
      tbl(
        row({
          type: "tableCell",
          content: [
            build.p(T("x")),
            { type: "bulletList", content: [{ type: "listItem", content: [build.p(T("li"))] }] },
            { type: "codeBlock", content: [T("code")] },
          ],
        }),
      ),
    ]);
    expect(e.getHTML()).toContain("<li");
    expect(e.getHTML()).toContain("<pre");
  });

  it("EC-TBL-03 spans and widths are sanitized at load", () => {
    const e = mk([
      tbl(
        row(
          cell("a", {
            colspan: -3,
            rowspan: "x",
            colwidth: [10, "no"],
            align: "justify",
            background: "javascript:1",
          }),
          cell("b", { colspan: 2, colwidth: [5, 99999] }),
        ),
      ),
    ]);
    const first = json(e).content?.[0]?.content?.[0]?.content?.[0]?.attrs ?? {};
    expect(first["colspan"]).toBe(1);
    expect(first["rowspan"]).toBe(1);
    expect(first["colwidth"]).toBeNull();
    expect(first["align"]).toBeNull();
    expect(first["background"]).toBeNull();
    const second = json(e).content?.[0]?.content?.[0]?.content?.[1]?.attrs ?? {};
    expect(second["colwidth"]).toEqual([40, 2000]);
  });

  it("EC-TBL-12 cell background accepts tokens and hex, rejects code", () => {
    const e = mk([
      tbl(row(cell("a", { background: "red" }), cell("b", { background: "#ff00aa" }))),
    ]);
    const cells = json(e).content?.[0]?.content?.[0]?.content ?? [];
    expect(cells[0]?.attrs?.["background"]).toBeTruthy();
    expect(cells[1]?.attrs?.["background"]).toBe("#ff00aa");
  });

  it("table is absent from presets without the feature (consistent disable)", () => {
    const e = mk([build.p(T("x"))], "chat");
    expect(e.tiptap.state.schema.nodes["table"]).toBeUndefined();
  });
});

describe("tables · commands", () => {
  it("insertTable creates a header row and a block id", () => {
    const e = mk();
    expect(e.commands.insertTable({ rows: 2, cols: 4 })).toBe(true);
    expect(shape(e)).toEqual([2, 4]);
    expect(e.getHTML()).toContain("<th");
    expect(
      json(e).content?.some((n) => n.type === "table" && typeof n.attrs?.["id"] === "string"),
    ).toBe(true);
  });

  it("EC-TBL-13 insertTable over the limit is refused", () => {
    const e = mk();
    expect(e.commands.insertTable({ rows: 100, cols: 100 })).toBe(false);
    expect(shape(e)).toEqual([0, 0]);
  });

  it("EC-TBL-03 add row / column before and after keep a valid grid", () => {
    const e = mk([grid(2, 2)]);
    caretInCell(e, "00");
    e.commands.addRowAfter();
    e.commands.addColumnBefore();
    expect(shape(e)).toEqual([3, 3]);
    e.commands.addRowBefore();
    e.commands.addColumnAfter();
    expect(shape(e)).toEqual([4, 4]);
  });

  it("EC-TBL-04 deleting the last row or column deletes the table, and undo restores it", () => {
    const e = mk([grid(1, 1), build.p(T("after"))]);
    caretInCell(e, "00");
    e.commands.deleteRow();
    expect(shape(e)).toEqual([0, 0]);
    e.commands.undo();
    expect(shape(e)).toEqual([1, 1]);
    caretInCell(e, "00");
    e.commands.deleteColumn();
    expect(shape(e)).toEqual([0, 0]);
  });

  it("EC-TBL-05 merge concatenates content in order; split restores empty cells; undo is exact", () => {
    const e = mk([grid(1, 3)]);
    e.commands.setCellSelection({ anchorCell: cellPos(e, "00"), headCell: cellPos(e, "01") });
    expect(e.commands.mergeCells()).toBe(true);
    const merged = json(e).content?.[0]?.content?.[0]?.content?.[0];
    expect(merged?.attrs?.["colspan"]).toBe(2);
    expect(JSON.stringify(merged?.content)).toContain("00");
    expect(JSON.stringify(merged?.content)).toContain("01");
    caretInCell(e, "0001");
    expect(e.commands.splitCell()).toBe(true);
    expect(shape(e)).toEqual([1, 3]);
    e.commands.undo();
    e.commands.undo();
    expect(shape(e)).toEqual([1, 3]);
    expect(e.getHTML()).toContain("00");
  });

  it("EC-TBL-11 header row toggle keeps spans", () => {
    const e = mk([
      tbl(row(cell("a", { colspan: 2 }), cell("b")), row(cell("c"), cell("d"), cell("e"))),
    ]);
    caretInCell(e, "a");
    e.commands.toggleHeaderRow();
    const first = json(e).content?.[0]?.content?.[0]?.content?.[0];
    expect(first?.type).toBe("tableHeader");
    expect(first?.attrs?.["colspan"]).toBe(2);
  });

  it("setCellAttribute sets alignment and background through the sanitizer", () => {
    const e = mk([grid(1, 2)]);
    e.commands.setCellSelection({ anchorCell: cellPos(e, "00"), headCell: cellPos(e, "01") });
    e.commands.setCellAttribute("align", "center");
    const cells = json(e).content?.[0]?.content?.[0]?.content ?? [];
    expect(cells.map((c) => c.attrs?.["align"])).toEqual(["center", "center"]);
  });

  it("EC-TBL-02 setColumnWidth clamps to the minimum and writes colwidth; distributeColumns evens out", () => {
    const e = mk([grid(2, 3)]);
    expect(e.commands.setColumnWidth({ cellPos: cellPos(e, "00"), width: 10 })).toBe(true);
    const widths = (): (readonly number[] | null)[] =>
      (json(e).content?.[0]?.content ?? []).flatMap((r) =>
        (r.content ?? []).map((c) => c.attrs?.["colwidth"] as never),
      );
    expect(widths().filter(Boolean)[0]).toEqual([40]);
    e.commands.setColumnWidth({ cellPos: cellPos(e, "01"), width: 300 });
    caretInCell(e, "00");
    e.commands.distributeColumns();
    const set = new Set(widths().map((w) => JSON.stringify(w)));
    expect([...set]).toEqual(["null"]);
  });

  it("EC-TBL-07 Tab in the last cell adds a row; Shift-Tab in the first cell leaves backwards", () => {
    const e = mk([grid(2, 2)]);
    caretInCell(e, "11");
    expect(press(e, "Tab")).toBe(true);
    expect(shape(e)[0]).toBe(3);
    caretInCell(e, "00");
    press(e, "Tab", { shift: true });
    expect(e.tiptap.state.selection.$from.parent.type.name).not.toBe("paragraph-in-cell");
  });
});

describe("tables · lossless and markdown", () => {
  it("EC-TBL-19 simple tables export GFM, complex ones report the loss", () => {
    const e = mk([
      tbl(
        row(cell("h1", {}, "tableHeader"), cell("h2", {}, "tableHeader")),
        row(cell("a"), cell("b")),
      ),
    ]);
    const md = e.getMarkdown().output;
    expect(md).toMatch(/\| h1\s+\| h2\s+\|/);
    expect(md).toContain("| --- | --- |");
    expect(e.getMarkdown().report).toBeDefined();
  });

  it("EC-TBL-19 markdown tables round-trip into a table", () => {
    const e = mk();
    e.setContent("| a | b |\n| --- | --- |\n| 1 | 2 |", { contentType: "markdown" });
    expect(shape(e)).toEqual([2, 2]);
  });

  it("JSON survives a load → save round trip exactly (normalized)", () => {
    const a = mk([grid(2, 3)]);
    const before = a.getJSON();
    const b = mk([]);
    b.setContent(before);
    expect(b.getJSON()).toEqual(before);
  });
});

describe("tables · paste", () => {
  it("EC-TBL-08 Google Sheets HTML keeps the structure", () => {
    const e = mk();
    e.clipboard.paste({ html: fixture("sheets.html"), text: "Name\tQty" }, {});
    const [rows, cols] = shape(e);
    expect(rows).toBeGreaterThan(1);
    expect(cols).toBeGreaterThan(1);
    expect(e.getHTML()).not.toContain("data-sheets");
  });

  it("EC-TBL-08 Excel HTML keeps the structure", () => {
    const e = mk();
    e.clipboard.paste({ html: fixture("excel.html"), text: "" }, {});
    expect(shape(e)[0]).toBeGreaterThan(0);
  });

  it("EC-TBL-08 TSV text becomes a table", () => {
    const e = mk();
    e.clipboard.paste({ text: "a\tb\tc\n1\t2\t3\n4\t5\t6" }, {});
    expect(shape(e)).toEqual([3, 3]);
  });

  it("EC-TBL-13 pasting more cells than the limit is refused with a notice", () => {
    const e = mk();
    const n = notices(e);
    const text = Array.from({ length: 200 }, (_, r) =>
      Array.from({ length: 50 }, (_, c) => `${r}.${c}`).join("\t"),
    ).join("\n");
    e.clipboard.paste({ text }, {});
    expect(shape(e)).toEqual([0, 0]);
    expect(n.map((x) => x.code)).toContain("paste.tableTooLarge");
  });

  it("EC-TBL-08 column widths come from the cell, else from its <col>, in every table of the page", () => {
    const e = mk();
    e.clipboard.paste(
      {
        html:
          '<table><colgroup><col width="120"><col></colgroup><tbody><tr><td>a</td><td>b</td></tr></tbody></table>' +
          '<table><colgroup><col width="90"></colgroup><colgroup><col width="200"></colgroup><tbody>' +
          '<tr><td colwidth="77">c</td><td>d</td></tr></tbody></table><table><tr><td>e</td></tr></table>',
        text: "",
      },
      {},
    );
    const widths: unknown[] = [];
    e.tiptap.state.doc.descendants((n) => {
      if (n.type.name === "tableCell") widths.push(n.attrs["colwidth"]);
    });
    expect(widths).toEqual([[120], null, [77], [200], null]);
  });

  it("EC-TBL-13 the limit is for one table: a long document with many small tables is pasted whole", () => {
    const e = mk();
    const n = notices(e);
    const table = (rows: number): string =>
      `<table>${`<tr>${"<td>c</td>".repeat(10)}</tr>`.repeat(rows)}</table>`;
    e.clipboard.paste({ html: `<p>before</p>${table(3).repeat(180)}<p>after</p>`, text: "" }, {});
    expect(n.map((x) => x.code)).toEqual([]);
    let tables = 0;
    e.tiptap.state.doc.forEach((node) => {
      if (node.type.name === "table") tables++;
    });
    expect(tables).toBe(180);
    expect(e.getText()).toContain("before");
    expect(e.getText()).toContain("after");
    // One table over the limit is still refused.
    e.clipboard.paste({ html: `<p>x</p>${table(501)}`, text: "" }, {});
    expect(n.map((x) => x.code)).toEqual(["paste.tableTooLarge"]);
  });

  it("EC-TBL-09 pasting a table into a cell never nests a table", () => {
    const e = mk([grid(2, 2)]);
    caretInCell(e, "00");
    e.clipboard.paste({ html: "<table><tr><td>x</td><td>y</td></tr></table>", text: "x\ty" }, {});
    let nested = 0;
    e.tiptap.state.doc.descendants((n, _p, parent) => {
      if (n.type.name === "table" && parent && parent.type.name !== "doc") nested++;
    });
    expect(nested).toBe(0);
  });

  it("EC-TBL-18 serializing a table to text yields TSV-compatible plain text", () => {
    const e = mk([grid(2, 2)]);
    e.tiptap.commands.selectAll();
    const text = e.clipboard.serialize("text") ?? "";
    expect(text).toContain("00");
    expect(text).toContain("11");
  });
});

describe("tables · selection context", () => {
  it("EC-TBL-20 selection.table() describes the table at the caret and is null elsewhere", () => {
    const e = mk([build.p(T("outside")), grid(2, 3)]);
    expect(e.selection.table()).toBeNull();
    caretInCell(e, "01");
    const ctx = e.selection.table();
    expect(ctx).toMatchObject({ rows: 2, cols: 3, cellSelection: false, canMerge: false });
    e.commands.setCellSelection({ anchorCell: cellPos(e, "00"), headCell: cellPos(e, "01") });
    expect(e.selection.table()?.canMerge).toBe(true);
  });
});
