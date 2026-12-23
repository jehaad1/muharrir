import { cellsFromStrings } from "../csv.ts";
import type { CellValue, Field, Row } from "../model.ts";
import { cellOf, cellText, isFormulaError, type ValueContext } from "../values.ts";

/** Fields whose cells can be written from text. */
export const isWritable = (f: Field): boolean =>
  !["formula", "rollup", "createdAt", "updatedAt", "createdBy", "updatedBy", "files"].includes(
    f.type,
  );

/** Cells as tab-separated text (spreadsheet-compatible; tabs/newlines inside a cell become spaces). */
export function rowsToTsv(
  fields: readonly Field[],
  rows: readonly Row[],
  ctx: ValueContext,
  header = false,
): string {
  const clean = (s: string): string => s.replace(/[\t\r\n]+/g, " ");
  const lines = header ? [fields.map((f) => clean(f.name)).join("\t")] : [];
  for (const row of rows)
    lines.push(
      fields
        .map((f) => {
          const v = cellOf(row, f, ctx);
          return clean(isFormulaError(v) ? v.error : cellText(f, v, ctx));
        })
        .join("\t"),
    );
  return lines.join("\n");
}

/** What a paste does: updates to existing rows and brand-new rows (beyond the end of the table). */
export interface PastePlan {
  readonly updates: readonly {
    readonly rowId: string;
    readonly patch: Readonly<Record<string, CellValue>>;
  }[];
  readonly creates: readonly Readonly<Record<string, CellValue>>[];
}

/**
 * Plan pasting a text block at (`startRow`, `startCol`): cell (i, j) goes to `rows[startRow + i]` × `fields[startCol + j]`;
 * rows past the end become new rows; columns past the last field are dropped; read-only fields are skipped. Unconvertible
 * text clears nothing (the cell is left alone), so a bad paste never destroys data.
 *
 * @example
 * planPaste(fields, rows, parseCsv(clipboard, "\t").rows, 3, 1, ctx)
 * @since 1.0.0
 */
export function planPaste(
  fields: readonly Field[],
  rows: readonly Row[],
  matrix: readonly (readonly string[])[],
  startRow: number,
  startCol: number,
  ctx: ValueContext,
): PastePlan {
  const updates: { rowId: string; patch: Record<string, CellValue> }[] = [];
  const creates: Record<string, CellValue>[] = [];
  matrix.forEach((line, i) => {
    const targets = fields.slice(startCol, startCol + line.length);
    // cellsFromStrings leaves formula / metadata / file fields alone, so a paste never writes computed columns.
    const patch = { ...cellsFromStrings(targets, line, ctx) };
    if (Object.keys(patch).length === 0) return;
    const row = rows[startRow + i];
    if (row) updates.push({ rowId: row.id, patch });
    else creates.push(patch);
  });
  return { updates, creates };
}

/** Split a list into chunks (pasting 5,000 rows creates them 100 at a time; docs/internals/database.md §7). */
export function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
