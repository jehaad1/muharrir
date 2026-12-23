import { type DocNode, num } from "../node.ts";
import { HEADER_FILL, printColor } from "./colors.ts";

/** Renders the blocks of one cell (supplied by the block writer: tables nest back into blocks). */
export type CellWriter = (cell: DocNode) => string;

const TWIPS_PER_PX = 15;

function span(value: unknown): number {
  return Math.max(1, Math.min(64, Math.trunc(num(value, 1))));
}

/**
 * A table as `w:tbl`: column widths from `colwidth`, `gridSpan` for column spans, `vMerge` for row spans (covered
 * columns of later rows get continuation cells), header rows marked `w:tblHeader`, cell colors as shading.
 */
export function tableXml(table: DocNode, cell: CellWriter, rtl: boolean, indent: number): string {
  const rows = table.content.filter((r) => r.type === "tableRow");
  // Column count: the widest row once spans are counted.
  let columns = 0;
  for (const row of rows) {
    columns = Math.max(
      columns,
      row.content.reduce((n, c) => n + span(c.attrs["colspan"]), 0),
    );
  }
  columns = Math.max(1, columns);
  const widths: number[] = Array.from({ length: columns }, () => 0);
  // Per column: rows still covered by a cell above, and how many columns that cell spans (at its first column).
  const covered: { rows: number; span: number }[] = Array.from({ length: columns }, () => ({
    rows: 0,
    span: 1,
  }));
  const body: string[] = [];
  for (const row of rows) {
    let col = 0;
    const cells: string[] = [];
    const isHeader = row.content.length > 0 && row.content.every((c) => c.type === "tableHeader");
    // Under a merged cell every row has one continuation cell, as wide as the merged one.
    const skipCovered = (): void => {
      for (let above = covered[col]; above && above.rows > 0; above = covered[col]) {
        cells.push(
          `<w:tc><w:tcPr><w:tcW w:w="0" w:type="auto"/>${above.span > 1 ? `<w:gridSpan w:val="${above.span}"/>` : ""}<w:vMerge/></w:tcPr><w:p/></w:tc>`,
        );
        for (let k = 0; k < above.span; k++) {
          const c = covered[col + k];
          if (c) c.rows--;
        }
        col += above.span;
      }
    };
    for (const c of row.content) {
      skipCovered();
      if (col >= columns) break;
      const colspan = Math.min(span(c.attrs["colspan"]), columns - col);
      const rowspan = span(c.attrs["rowspan"]);
      const stored = Array.isArray(c.attrs["colwidth"]) ? c.attrs["colwidth"] : [];
      let own = 0;
      for (let k = 0; k < colspan; k++) {
        const w = Math.round(num(stored[k], 0) * TWIPS_PER_PX);
        own = w > 0 && own >= 0 ? own + w : -1;
        if (w > 0 && widths[col + k] === 0) widths[col + k] = w;
        covered[col + k] = { rows: rowspan - 1, span: colspan };
      }
      // A cell without a width of its own says so: a reader must not take the grid's guess for a choice.
      const width = own > 0 ? `w:w="${own}" w:type="dxa"` : 'w:w="0" w:type="auto"';
      const fill =
        printColor(c.attrs["background"])?.fill ?? (c.type === "tableHeader" ? HEADER_FILL : "");
      const props = `<w:tcPr><w:tcW ${width}/>${colspan > 1 ? `<w:gridSpan w:val="${colspan}"/>` : ""}${rowspan > 1 ? '<w:vMerge w:val="restart"/>' : ""}${fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>` : ""}</w:tcPr>`;
      cells.push(`<w:tc>${props}${cell(c) || "<w:p/>"}</w:tc>`);
      col += colspan;
    }
    skipCovered();
    body.push(`<w:tr>${isHeader ? "<w:trPr><w:tblHeader/></w:trPr>" : ""}${cells.join("")}</w:tr>`);
  }
  const fallback = Math.floor(9000 / columns);
  const grid = widths.map((w) => `<w:gridCol w:w="${w > 0 ? w : fallback}"/>`).join("");
  const borders = ["top", "left", "bottom", "right", "insideH", "insideV"]
    .map((side) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="BFC4CC"/>`)
    .join("");
  return `<w:tbl><w:tblPr>${rtl ? "<w:bidiVisual/>" : ""}<w:tblW w:w="0" w:type="auto"/>${indent > 0 ? `<w:tblInd w:w="${indent}" w:type="dxa"/>` : ""}<w:tblBorders>${borders}</w:tblBorders><w:tblLayout w:type="autofit"/></w:tblPr><w:tblGrid>${grid}</w:tblGrid>${body.join("")}</w:tbl>`;
}
