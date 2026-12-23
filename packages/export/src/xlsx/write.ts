import type { JSONObject } from "@muharrir/core";
import { writeZip } from "@muharrir/core";
import { tableRows } from "../csv.ts";
import { esc } from "../xml.ts";

const encoder = new TextEncoder();

/** Column letters for a zero-based index (`0 → A`, `26 → AA`). */
export function columnLetters(index: number): string {
  let n = index;
  let out = "";
  do {
    out = String.fromCharCode(65 + (n % 26)) + out;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return out;
}

/**
 * A document table as a one-sheet `.xlsx` (SpreadsheetML, store-only ZIP, inline strings; numbers stay numbers).
 * Cells are text or numbers only — never formulas — so untrusted content cannot execute in the spreadsheet.
 *
 * @example
 * ```tsx
 * import { csvToTable, tableToXlsx } from "@muharrir/export";
 *
 * const bytes = tableToXlsx(csvToTable("name,city\nSara,Riyadh"), "People");
 * ```
 * @since 1.0.0
 */
export function tableToXlsx(table: JSONObject, sheetName = "Sheet1"): Uint8Array {
  const rows = tableRows(table);
  const sheetRows = rows
    .map((row, r) => {
      const cells = row
        .map((value, c) => {
          const ref = `${columnLetters(c)}${r + 1}`;
          if (/^-?\d{1,15}(\.\d{1,10})?$/.test(value)) return `<c r="${ref}"><v>${value}</v></c>`;
          return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${esc(value)}</t></is></c>`;
        })
        .join("");
      return `<row r="${r + 1}">${cells}</row>`;
    })
    .join("");
  const name = esc(sheetName.replace(/[\\/?*[\]:]/g, " ").slice(0, 31) || "Sheet1");
  const NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const PR = "http://schemas.openxmlformats.org/package/2006/relationships";
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const files = [
    {
      path: "[Content_Types].xml",
      text: `${head}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`,
    },
    {
      path: "_rels/.rels",
      text: `${head}<Relationships xmlns="${PR}"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    },
    {
      path: "xl/workbook.xml",
      text: `${head}<workbook xmlns="${NS}" xmlns:r="${R}"><sheets><sheet name="${name}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    },
    {
      path: "xl/_rels/workbook.xml.rels",
      text: `${head}<Relationships xmlns="${PR}"><Relationship Id="rId1" Type="${R}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    },
    {
      path: "xl/worksheets/sheet1.xml",
      text: `${head}<worksheet xmlns="${NS}"><sheetData>${sheetRows}</sheetData></worksheet>`,
    },
  ];
  return writeZip(files.map((f) => ({ path: f.path, data: encoder.encode(f.text) })));
}
