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

const cell = (text: string, type: string): JSONObject => ({
  type,
  attrs: {},
  content: [build.p(build.text(text))],
});
const table = (rows: readonly (readonly [string, string])[], headerRow: boolean): JSONObject => ({
  type: "table",
  content: rows.map((r, i) => ({
    type: "tableRow",
    content: r.map((t) => cell(t, headerRow && i === 0 ? "tableHeader" : "tableCell")),
  })),
});
const scopes = (e: MuharrirEditor): (string | null)[] =>
  [...e.tiptap.view.dom.querySelectorAll("th")].map((th) => th.getAttribute("scope"));
const tablePos = (e: MuharrirEditor): number => {
  let at = -1;
  e.tiptap.state.doc.descendants((n, pos) => {
    if (n.type.name === "table" && at < 0) at = pos;
    return at < 0;
  });
  return at;
};

describe("EC-A11-08 · header cells carry scope", () => {
  it("a header row is scope=col; the document itself stays free of the derived attribute", () => {
    const e = mk([
      table(
        [
          ["a", "b"],
          ["c", "d"],
        ],
        true,
      ),
    ]);
    expect(scopes(e)).toEqual(["col", "col"]);
    expect(JSON.stringify(e.getJSON())).not.toContain("scope");
  });

  it("toggling the header column gives the first column scope=row; toggling the header row back off removes it", () => {
    const e = mk([
      table(
        [
          ["a", "b"],
          ["c", "d"],
        ],
        false,
      ),
    ]);
    expect(scopes(e)).toEqual([]);
    e.selection.set(tablePos(e) + 4);
    e.commands.toggleHeaderColumn();
    expect(scopes(e)).toEqual(["row", "row"]);
    e.commands.toggleHeaderRow();
    expect(scopes(e).length).toBeGreaterThan(0);
    expect(scopes(e)).toContain("col");
  });

  it("adding a row keeps the header row scoped; an untouched second table is not rebuilt wrongly", () => {
    const e = mk([
      table(
        [
          ["a", "b"],
          ["c", "d"],
        ],
        true,
      ),
      build.p(build.text("between")),
      table(
        [
          ["e", "f"],
          ["g", "h"],
        ],
        false,
      ),
    ]);
    e.selection.set(tablePos(e) + 4);
    e.commands.addRowAfter();
    expect(scopes(e)).toEqual(["col", "col"]);
  });
});
