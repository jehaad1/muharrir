import type { JSONObject } from "@muharrir/core";
import { node } from "../node.ts";
import { elements, first, type XmlElement } from "../xml.ts";
import { backgroundName, HEADER_FILL, realFill } from "./colors.ts";
import { type Pkg, styleName } from "./read-model.ts";

const TWIPS_PER_PX = 15;

interface Cell {
  type: "tableHeader" | "tableCell";
  attrs: Record<string, unknown>;
  content: readonly JSONObject[];
}

type Attrs = Readonly<Record<string, unknown>>;
const attrsOf = (block: JSONObject): Attrs => (block["attrs"] ?? {}) as Attrs; // as-ok: built by the block reader

/** Side of the page the text of a paragraph is on, when it says so. */
function sideOf(block: JSONObject): string | undefined {
  const { textAlign, dir } = attrsOf(block);
  if (block["type"] !== "paragraph") return undefined;
  if (textAlign === "center") return "center";
  if (textAlign === "end") return dir === "rtl" ? "left" : "right";
  if (textAlign === "start") return dir === "rtl" ? "right" : "left";
  return undefined;
}

/** One alignment for the whole cell when all its paragraphs agree: that is where the editor keeps it. */
function alignCell(cell: Cell): void {
  const side = cell.content[0] && sideOf(cell.content[0]);
  const whole = side !== undefined && cell.content.every((b) => sideOf(b) === side);
  if (whole) cell.attrs["align"] = side;
  cell.content = cell.content.map((b) => {
    const { textAlign, ...attrs } = attrsOf(b);
    if (!whole && textAlign !== "start") return b;
    const { attrs: _attrs, ...rest } = b;
    return { ...node("", attrs), ...rest };
  });
}

const count = (value: string | undefined): number => Math.max(1, Math.trunc(Number(value)) || 1);

/** A `w:tbl` as a table node (`null` when it has no rows); `read` reads the blocks of one cell. */
export function readTable(
  tbl: XmlElement,
  pkg: Pkg,
  read: (tc: XmlElement) => readonly JSONObject[],
): JSONObject | null {
  const grid = elements(first(tbl, "tblGrid"), "gridCol").map((g) =>
    Math.round(Number(g.attrs["w"] ?? 0) / TWIPS_PER_PX),
  );
  const rows: Cell[][] = [];
  const open: (Cell | undefined)[] = []; // origin cell of a vertical merge per grid column
  for (const tr of elements(tbl).flatMap((e) =>
    e.name === "tr" ? [e] : e.name === "sdt" ? elements(first(e, "sdtContent"), "tr") : [],
  )) {
    const trPr = first(tr, "trPr");
    const header = Boolean(first(trPr, "tblHeader"));
    const cells: Cell[] = [];
    let col = 0;
    const place = (cell: Cell, span: number, merged: boolean): void => {
      for (let k = 0; k < span; k++) open[col + k] = merged ? cell : undefined;
      cells.push(cell);
      col += span;
    };
    // A row may start further in than the table does.
    const before = Number(first(trPr, "gridBefore")?.attrs["val"] ?? 0);
    for (let k = 0; k < Math.min(64, before); k++)
      place({ type: "tableCell", attrs: {}, content: [node("paragraph")] }, 1, false);
    for (const tc of elements(tr).flatMap((e) =>
      e.name === "tc" ? [e] : e.name === "sdt" ? elements(first(e, "sdtContent"), "tc") : [],
    )) {
      const tcPr = first(tc, "tcPr");
      const span = count(first(tcPr, "gridSpan")?.attrs["val"]);
      const merge = first(tcPr, "vMerge");
      const origin = open[col];
      if (merge && merge.attrs["val"] !== "restart" && origin) {
        origin.attrs["rowspan"] = Number(origin.attrs["rowspan"] ?? 1) + 1;
        col += span;
        continue;
      }
      const lead = first(first(first(tc, "p"), "pPr"), "pStyle")?.attrs["val"];
      const isHeader = header || styleName(pkg, lead) === "table heading";
      const fill = realFill(first(tcPr, "shd")?.attrs["fill"]);
      const name = fill && backgroundName(fill);
      const widths = grid.slice(col, col + span);
      const sized =
        first(tcPr, "tcW")?.attrs["type"] !== "auto" &&
        widths.length === span &&
        widths.every((w) => w > 0);
      const cell: Cell = {
        type: isHeader ? "tableHeader" : "tableCell",
        attrs: {
          ...(span > 1 ? { colspan: span } : {}),
          ...(sized ? { colwidth: widths } : {}),
          ...(fill && !(isHeader && fill === HEADER_FILL)
            ? { background: name ? `${name}-bg` : `#${fill.toLowerCase()}` }
            : {}),
        },
        content: read(tc),
      };
      alignCell(cell);
      place(cell, span, Boolean(merge));
    }
    rows.push(cells);
  }
  if (rows.length === 0) return null;
  return node(
    "table",
    first(first(tbl, "tblPr"), "bidiVisual") ? { dir: "rtl" } : {},
    rows.map((cells) =>
      node(
        "tableRow",
        {},
        cells.map((c) => node(c.type, c.attrs, c.content)),
      ),
    ),
  );
}
