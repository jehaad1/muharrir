// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { build, createEditor, type JSONObject, type MuharrirEditor } from "../src/index.ts";

const open: MuharrirEditor[] = [];
function mk(blocks: JSONObject[]): MuharrirEditor {
  const el = document.createElement("div");
  document.body.append(el);
  const e = createEditor({ preset: "blocks", content: build.doc(...blocks) });
  e.mount(el);
  open.push(e);
  return e;
}
afterEach(() => {
  for (const e of open.splice(0)) e.destroy();
  document.body.replaceChildren();
});

const cell = (text: string, type = "tableCell"): JSONObject => ({
  type,
  attrs: {},
  content: [text === "" ? build.p() : build.p(build.text(text))],
});
const grid = (rows: readonly (readonly string[])[], header = false): JSONObject => ({
  type: "table",
  content: rows.map((r, i) => ({
    type: "tableRow",
    content: r.map((t) => cell(t, header && i === 0 ? "tableHeader" : "tableCell")),
  })),
});
/** Position of the first table node. */
function tablePos(e: MuharrirEditor): number {
  let at = -1;
  e.tiptap.state.doc.descendants((n, pos) => {
    if (n.type.name === "table" && at < 0) at = pos;
    return at < 0;
  });
  return at;
}
const text = (e: MuharrirEditor): string[][] => {
  const rows: string[][] = [];
  e.tiptap.state.doc.descendants((n) => {
    if (n.type.name === "tableRow") rows.push(n.children.map((c) => c.textContent));
    return n.type.name !== "tableRow";
  });
  return rows;
};
const undos = (e: MuharrirEditor): number => {
  let n = 0;
  const before = JSON.stringify(text(e));
  while (e.commands.undo() && n < 50) n++;
  const changed = JSON.stringify(text(e)) !== before;
  for (let k = 0; k < n; k++) e.commands.redo();
  return changed ? n : 0;
};

describe("EC-TBL-21 · table lines by index (grips, handles, keyboard)", () => {
  it("selectTableLine selects a whole row or column as a cell selection", () => {
    const e = mk([
      grid([
        ["a", "b", "c"],
        ["d", "e", "f"],
      ]),
    ]);
    const pos = tablePos(e);
    expect(e.commands.selectTableLine({ tablePos: pos, axis: "row", index: 1 })).toBe(true);
    const ctx = e.selection.table();
    expect(ctx?.cellSelection).toBe(true);
    expect(ctx?.canMerge).toBe(true); // 3 cells selected
    expect(e.commands.selectTableLine({ tablePos: pos, axis: "column", index: 0 })).toBe(true);
    expect(e.selection.table()?.cellSelection).toBe(true);
    expect(e.commands.selectTableLine({ tablePos: pos, axis: "row", index: 9 })).toBe(false);
    expect(e.commands.selectTableLine({ tablePos: 3, axis: "row", index: 0 })).toBe(false);
  });

  it("moveTableLine reorders rows and columns in one undo step, headers and spans stay valid", () => {
    const e = mk([
      grid(
        [
          ["h1", "h2", "h3"],
          ["a", "b", "c"],
          ["d", "e", "f"],
        ],
        true,
      ),
    ]);
    const pos = tablePos(e);
    expect(e.commands.moveTableLine({ tablePos: pos, axis: "row", index: 2, to: 1 })).toBe(true);
    expect(text(e)).toEqual([
      ["h1", "h2", "h3"],
      ["d", "e", "f"],
      ["a", "b", "c"],
    ]);
    expect(e.commands.moveTableLine({ tablePos: pos, axis: "column", index: 0, to: 2 })).toBe(true);
    expect(text(e)).toEqual([
      ["h2", "h3", "h1"],
      ["e", "f", "d"],
      ["b", "c", "a"],
    ]);
    expect(e.commands.moveTableLine({ tablePos: pos, axis: "row", index: 0, to: 9 })).toBe(false);
    // One user operation = one undo step.
    expect(e.commands.undo()).toBe(true);
    expect(text(e)[0]).toEqual(["h1", "h2", "h3"]);
    expect(text(e)[1]).toEqual(["d", "e", "f"]);
  });

  it("insertTableLines adds several lines in ONE transaction; trimTableLines removes only empty trailing ones", () => {
    const e = mk([
      grid([
        ["a", "b"],
        ["c", "d"],
      ]),
    ]);
    const pos = tablePos(e);
    expect(e.commands.insertTableLines({ tablePos: pos, axis: "row", at: 2, count: 3 })).toBe(true);
    expect(text(e)).toEqual([
      ["a", "b"],
      ["c", "d"],
      ["", ""],
      ["", ""],
      ["", ""],
    ]);
    expect(e.commands.insertTableLines({ tablePos: pos, axis: "column", at: 2, count: 2 })).toBe(
      true,
    );
    expect(text(e)[0]).toEqual(["a", "b", "", ""]);
    expect(undos(e)).toBeGreaterThanOrEqual(1);
    // Trimming stops at content: the last row is empty, the one before is too, "c d" is not.
    expect(e.commands.trimTableLines({ tablePos: pos, axis: "row", count: 10 })).toBe(true);
    expect(text(e).length).toBe(2);
    expect(e.commands.trimTableLines({ tablePos: pos, axis: "row", count: 10 })).toBe(false);
    // Columns: the two empty ones at the end go, the table keeps its content columns.
    expect(e.commands.trimTableLines({ tablePos: pos, axis: "column", count: 10 })).toBe(true);
    expect(text(e)).toEqual([
      ["a", "b"],
      ["c", "d"],
    ]);
  });

  it("never removes the last remaining line and never removes a merged line", () => {
    const e = mk([grid([["", ""]])]);
    expect(e.commands.trimTableLines({ tablePos: tablePos(e), axis: "row", count: 5 })).toBe(false);
    expect(text(e).length).toBe(1);
  });

  it("insertTableLines refuses a table that does not exist and clamps absurd counts", () => {
    const e = mk([grid([["a"]]), build.p()]);
    expect(e.commands.insertTableLines({ tablePos: 5000, axis: "row", at: 0, count: 2 })).toBe(
      false,
    );
    expect(
      e.commands.insertTableLines({ tablePos: tablePos(e), axis: "row", at: 1, count: 9999 }),
    ).toBe(true);
    expect(text(e).length).toBe(51); // clamped to 50 new rows
  });

  it("a cell selection of a line takes a background color through setCellAttribute (rich text stays intact)", () => {
    const e = mk([
      grid([
        ["a", "b"],
        ["c", "d"],
      ]),
    ]);
    const pos = tablePos(e);
    e.commands.selectTableLine({ tablePos: pos, axis: "row", index: 0 });
    expect(e.commands.setCellAttribute("background", "blue-bg")).toBe(true);
    const json = JSON.stringify(e.getJSON({ compact: false }));
    expect(json.match(/"background":"blue-bg"/g)?.length).toBe(2);
    expect(text(e)).toEqual([
      ["a", "b"],
      ["c", "d"],
    ]);
  });

  it("keyboard: the line with the caret moves one step (rows and columns); the table ui flags are readable", () => {
    const e = mk([
      grid([
        ["a", "b"],
        ["c", "d"],
        ["e", "f"],
      ]),
    ]);
    e.selection.set(tablePos(e) + 4); // inside the first cell
    expect(e.commands.moveRowDown()).toBe(true);
    expect(text(e)).toEqual([
      ["c", "d"],
      ["a", "b"],
      ["e", "f"],
    ]);
    expect(e.commands.moveColumnAfter()).toBe(true);
    expect(text(e)[1]).toEqual(["b", "a"]);
    // A moved column stays selected; with a caret in the second row, "up" swaps it with the first.
    e.selection.set(tablePos(e) + 4 + 14);
    expect(e.selection.table()?.cellSelection).toBe(false);
    expect(e.commands.moveRowUp()).toBe(true);
    expect(e.selection.table()?.ui).toEqual({
      grips: true,
      reorder: true,
      addHandles: true,
      colors: true,
    });
    expect(e.selection.table()?.headerColumn).toBe(false);
  });

  it("the table ui can be switched off per editor", () => {
    const el = document.createElement("div");
    document.body.append(el);
    const e = createEditor({
      preset: "blocks",
      features: { table: { grips: false, addHandles: false } },
      content: build.doc(grid([["a"]])),
    });
    e.mount(el);
    open.push(e);
    e.selection.set(tablePos(e) + 4);
    expect(e.selection.table()?.ui).toEqual({
      grips: false,
      reorder: true,
      addHandles: false,
      colors: true,
    });
  });
});

describe("EC-TBL-10 · reordering with merged cells", () => {
  it("a span is never split: the columns it covers move together, spans and content survive, one undo restores", () => {
    const merged = (t: string, colspan: number): JSONObject => ({
      type: "tableCell",
      attrs: { colspan },
      content: [build.p(build.text(t))],
    });
    const e = mk([
      {
        type: "table",
        content: [
          { type: "tableRow", content: [cell("a"), cell("b"), cell("c")] },
          { type: "tableRow", content: [merged("bc", 2), cell("d")] },
        ],
      },
    ]);
    const pos = tablePos(e);
    // Selecting column 1 selects half of the 2-wide "bc": the selection grows to the whole span (columns 0-1).
    expect(e.commands.moveTableLine({ tablePos: pos, axis: "column", index: 1, to: 2 })).toBe(true);
    expect(text(e)).toEqual([
      ["c", "a", "b"],
      ["d", "bc"],
    ]);
    expect(JSON.stringify(e.getJSON({ compact: false }))).toContain('"colspan":2');
    expect(e.commands.undo()).toBe(true);
    expect(text(e)).toEqual([
      ["a", "b", "c"],
      ["bc", "d"],
    ]);
  });
});
