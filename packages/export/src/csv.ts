import type { JSONObject } from "@muharrir/core";
import { type DocNode, node, plainText, toNode } from "./node.ts";

const FORMULA_START = /^[=+\-@\t\r]/;

/** One CSV field: quoted when needed (RFC 4180) and neutralized against spreadsheet formula injection. */
function field(value: string, guard: boolean): string {
  const safe =
    guard && FORMULA_START.test(value) && !/^-?\d+(\.\d+)?$/.test(value) ? `'${value}` : value;
  // `;` and tab are quoted too: readers that sniff the delimiter must never mistake a cell for a separator.
  return /[",;\t\r\n]/.test(safe) || safe !== safe.trim() ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** Cell text of a table cell: paragraphs joined by a newline. */
export function cellText(cell: DocNode): string {
  return cell.content.map(plainText).join("\n");
}

/** Rows of a table node as plain text (spans repeat nothing: a spanned cell appears once). */
export function tableRows(table: JSONObject): string[][] {
  return toNode(table)
    .content.filter((r) => r.type === "tableRow")
    .map((r) => r.content.map(cellText));
}

/** Options of {@link tableToCsv}. */
export interface CsvOptions {
  /** Prefix cells that start with `= + - @` so a spreadsheet never evaluates them (default on). */
  readonly formulaGuard?: boolean;
  /** Line ending (default `\r\n`, as RFC 4180). */
  readonly eol?: "\r\n" | "\n";
}

/**
 * A document table as CSV (UTF-8, quoted per RFC 4180, formula-injection guarded by default).
 *
 * @example
 * tableToCsv(tableNode); // 'Name,Qty\r\nApple,3\r\n'
 * @since 1.0.0
 */
export function tableToCsv(table: JSONObject, options: CsvOptions = {}): string {
  const eol = options.eol ?? "\r\n";
  return tableRows(table)
    .map((row) => row.map((v) => field(v, options.formulaGuard !== false)).join(","))
    .join(eol)
    .concat(eol);
}

/** The separator of the first record: the candidate that occurs most **outside quotes** (comma wins ties). */
function sniffSeparator(src: string): string {
  const counts = new Map<string, number>([
    [",", 0],
    [";", 0],
    ["\t", 0],
  ]);
  let quoted = false;
  for (const ch of src) {
    if (ch === '"') quoted = !quoted;
    else if (!quoted && (ch === "\n" || ch === "\r")) break;
    else if (!quoted && counts.has(ch)) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  }
  let best = ",";
  for (const [candidate, n] of counts) if (n > (counts.get(best) ?? 0)) best = candidate;
  return best;
}

/**
 * Parse CSV (RFC 4180: quotes, doubled quotes, embedded newlines; a UTF-8 BOM is ignored; `,` `;` or tab separators are detected).
 * @example
 * ```tsx
 * import { parseCsv } from "@muharrir/export";
 *
 * parseCsv("name,city\nSara,Riyadh"); // [["name", "city"], ["Sara", "Riyadh"]]
 * ```
 */
export function parseCsv(text: string): string[][] {
  const src = text.startsWith("﻿") ? text.slice(1) : text;
  const sep = sniffSeparator(src);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i] as string; // as-ok: i < length
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === sep) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/**
 * CSV as a Muharrir `table` (first row is the header row; ragged rows are padded). Limits guard against huge input.
 * @example
 * ```tsx
 * import { csvToTable } from "@muharrir/export";
 *
 * editor.setContent({ type: "doc", content: [csvToTable("name,city\nSara,Riyadh")] });
 * ```
 */
export function csvToTable(
  text: string,
  options: { readonly maxRows?: number; readonly maxCols?: number } = {},
): JSONObject {
  const maxRows = options.maxRows ?? 5000;
  const maxCols = options.maxCols ?? 100;
  const rows = parseCsv(text)
    .slice(0, maxRows)
    .map((r) => r.slice(0, maxCols));
  const width = Math.max(1, ...rows.map((r) => r.length));
  const cell = (type: string, value: string): JSONObject =>
    node(type, {}, [
      value === "" ? node("paragraph") : node("paragraph", {}, [{ type: "text", text: value }]),
    ]);
  const body = rows.map((r, i) =>
    node(
      "tableRow",
      {},
      Array.from({ length: width }, (_, c) =>
        cell(i === 0 ? "tableHeader" : "tableCell", r[c] ?? ""),
      ),
    ),
  );
  return node(
    "table",
    {},
    body.length > 0 ? body : [node("tableRow", {}, [cell("tableCell", "")])],
  );
}
