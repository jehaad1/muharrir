import type { Loss } from "@muharrir/core";
import { type JSONObject, MuharrirError } from "@muharrir/core";
import { elements, first, parseXml, textOf, type XmlElement } from "../xml.ts";
import { DEFAULT_ZIP_LIMITS, readZipAsync, type ZipLimits } from "../zip.ts";
import { dateFormatId, serialToIso } from "./dates.ts";

/** Options of {@link fromXlsx}. */
export interface XlsxImportOptions {
  readonly maxSheets?: number;
  readonly maxRows?: number;
  readonly maxCols?: number;
  /** Use the first row as header cells (default true). */
  readonly header?: boolean;
  readonly limits?: ZipLimits;
}

/** One imported sheet. */
export interface XlsxSheet {
  readonly name: string;
  /** Cell text, row-major, rectangular (`""` for empty cells). */
  readonly rows: readonly (readonly string[])[];
  readonly truncated: boolean;
}

/** What the workbook had that a table cannot hold. */
export interface XlsxImportReport {
  readonly format: "xlsx";
  readonly level: "L2";
  readonly losses: readonly Loss[];
}

/** Result of {@link fromXlsx}. */
export interface XlsxImport {
  /** A document: per visible sheet a heading with the sheet name and a table. */
  readonly json: JSONObject;
  readonly sheets: readonly XlsxSheet[];
  readonly report: XlsxImportReport;
}

const decoder = new TextDecoder();
const node = (type: string, content?: readonly JSONObject[]): JSONObject =>
  content ? { type, content } : { type };

/** Zero-based column of a cell reference (`B3` → 1, `AA1` → 26). */
export function columnOf(ref: string): number {
  let n = 0;
  for (const ch of ref) {
    const code = ch.charCodeAt(0);
    if (code < 65 || code > 90) break;
    n = n * 26 + (code - 64);
  }
  return n - 1;
}

const part = (files: ReadonlyMap<string, Uint8Array>, path: string): XmlElement | undefined => {
  const data = files.get(path);
  return data ? parseXml(decoder.decode(data)) : undefined;
};

/** Shared strings (plain and rich text; phonetic runs are ignored). */
function sharedStrings(root: XmlElement | undefined): string[] {
  return elements(root, "si").map((si) => {
    const direct = first(si, "t");
    if (direct) return textOf(direct);
    return elements(si, "r")
      .map((r) => {
        const t = first(r, "t");
        return t ? textOf(t) : "";
      })
      .join("");
  });
}

/** Style index → is the cell's number format a date/time? */
function dateStyles(root: XmlElement | undefined): ReadonlySet<number> {
  const formats = new Map<number, string>();
  for (const f of elements(first(root, "numFmts"), "numFmt")) {
    const id = Number(f.attrs["numFmtId"]);
    if (Number.isInteger(id)) formats.set(id, f.attrs["formatCode"] ?? "");
  }
  const out = new Set<number>();
  elements(first(root, "cellXfs"), "xf").forEach((xf, i) => {
    if (dateFormatId(Number(xf.attrs["numFmtId"] ?? 0), formats)) out.add(i);
  });
  return out;
}

interface Tally {
  formulas: number;
  merged: number;
  hiddenSheets: number;
  truncated: number;
  errors: number;
  richText: number;
}

/** Cell text for one `<c>`. */
function cellText(
  c: XmlElement,
  strings: readonly string[],
  dates: ReadonlySet<number>,
  system1904: boolean,
  tally: Tally,
): string {
  if (first(c, "f")) tally.formulas++;
  const type = c.attrs["t"] ?? "n";
  const v = first(c, "v");
  const raw = v ? textOf(v) : "";
  if (type === "inlineStr") {
    const is = first(c, "is");
    return is ? textOf(is) : "";
  }
  if (type === "s") return strings[Number(raw)] ?? "";
  if (type === "b") return raw === "1" ? "TRUE" : "FALSE";
  if (type === "e") {
    tally.errors++;
    return raw;
  }
  if (type === "str" || type === "d") return raw;
  const style = Number(c.attrs["s"] ?? 0);
  const n = Number(raw);
  if (raw !== "" && dates.has(style) && Number.isFinite(n))
    return serialToIso(n, system1904) ?? raw;
  return raw;
}

/**
 * Import an Excel `.xlsx`: every visible sheet becomes a heading and a table. Strings (shared, inline, rich), numbers,
 * booleans and **dates** (recognized from the cell's number format and written as ISO text without a time zone) are
 * read; **formulas are never evaluated or kept — their cached values are** (and counted in the report), merged
 * cells, hidden sheets, errors (`#DIV/0!` kept as text), styles, charts, pictures and validation are reported as lost.
 * Hostile workbooks are bounded (zip caps, XML depth/nodes, 20 sheets × 5 000 rows × 100 columns).
 *
 * @example
 * const { json, sheets, report } = await fromXlsx(new Uint8Array(await file.arrayBuffer()));
 * @since 1.0.0
 */
export async function fromXlsx(
  bytes: Uint8Array,
  options: XlsxImportOptions = {},
): Promise<XlsxImport> {
  const maxSheets = options.maxSheets ?? 20;
  const maxRows = options.maxRows ?? 5000;
  const maxCols = options.maxCols ?? 100;
  const entries = await readZipAsync(bytes, options.limits ?? DEFAULT_ZIP_LIMITS);
  const files = new Map(entries.map((e) => [e.path, e.data]));
  const workbook = part(files, "xl/workbook.xml");
  if (!workbook)
    throw new MuharrirError("E_SCHEMA", "Not a spreadsheet: xl/workbook.xml is missing.");
  const rels = new Map(
    elements(part(files, "xl/_rels/workbook.xml.rels"), "Relationship").map((r) => [
      r.attrs["Id"] ?? "",
      r.attrs["Target"] ?? "",
    ]),
  );
  const strings = sharedStrings(part(files, "xl/sharedStrings.xml"));
  const dates = dateStyles(part(files, "xl/styles.xml"));
  const system1904 = first(workbook, "workbookPr")?.attrs["date1904"] === "1";
  const tally: Tally = {
    formulas: 0,
    merged: 0,
    hiddenSheets: 0,
    truncated: 0,
    errors: 0,
    richText: 0,
  };

  const sheets: XlsxSheet[] = [];
  for (const s of elements(first(workbook, "sheets"), "sheet")) {
    if (s.attrs["state"] === "hidden" || s.attrs["state"] === "veryHidden") {
      tally.hiddenSheets++;
      continue;
    }
    if (sheets.length >= maxSheets) {
      tally.truncated++;
      continue;
    }
    const target = rels.get(s.attrs["id"] ?? "") ?? "";
    const path = target.startsWith("/") ? target.slice(1) : `xl/${target}`;
    // The part name comes from the (untrusted) rels file: it may only address a file inside the package.
    const root = path.includes("..") ? undefined : part(files, path);
    if (!root) continue;
    const data = first(root, "sheetData");
    const grid: string[][] = [];
    let truncated = false;
    for (const row of elements(data, "row")) {
      const r = Number(row.attrs["r"]) - 1;
      if (!Number.isInteger(r) || r < 0) continue;
      if (r >= maxRows) {
        truncated = true;
        break;
      }
      const line = grid[r] ?? [];
      for (const c of elements(row, "c")) {
        const col = columnOf(c.attrs["r"] ?? "");
        if (col < 0) continue;
        if (col >= maxCols) {
          truncated = true;
          continue;
        }
        line[col] = cellText(c, strings, dates, system1904, tally);
      }
      grid[r] = line;
    }
    tally.merged += elements(first(root, "mergeCells"), "mergeCell").length;
    if (truncated) tally.truncated++;
    let width = 1;
    for (const line of grid) if (line) width = Math.max(width, line.length); // `grid` is sparse: no map/spread
    const rows = Array.from({ length: Math.max(1, grid.length) }, (_, i) =>
      Array.from({ length: width }, (_, c) => grid[i]?.[c] ?? ""),
    );
    sheets.push({ name: s.attrs["name"] ?? `Sheet${sheets.length + 1}`, rows, truncated });
  }

  const header = options.header !== false;
  const content: JSONObject[] = sheets.flatMap((sheet) => {
    const cell = (type: string, text: string): JSONObject =>
      node(type, [text === "" ? node("paragraph") : node("paragraph", [{ type: "text", text }])]);
    const table = node(
      "table",
      sheet.rows.map((row, i) =>
        node(
          "tableRow",
          row.map((text) => cell(header && i === 0 ? "tableHeader" : "tableCell", text)),
        ),
      ),
    );
    const title: JSONObject = {
      type: "heading",
      attrs: { level: 2 },
      content: [{ type: "text", text: sheet.name }],
    };
    return [title, table];
  });
  const loss = (type: string, count: number): Loss[] =>
    count > 0 ? [{ kind: "node", type, attrs: ["*"], count }] : [];
  return {
    json: { type: "doc", content: content.length > 0 ? content : [{ type: "paragraph" }] },
    sheets,
    report: {
      format: "xlsx",
      level: "L2",
      losses: [
        ...loss("formula", tally.formulas),
        ...loss("mergedCells", tally.merged),
        ...loss("hiddenSheet", tally.hiddenSheets),
        ...loss("truncated", tally.truncated),
        ...loss("cellError", tally.errors),
        { kind: "node", type: "cellFormatting", attrs: ["*"], count: 1 },
      ],
    },
  };
}
