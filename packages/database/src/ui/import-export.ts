import { cellsFromStrings, exportCsv, inferFields, parseCsv } from "../csv.ts";
import type { Field, Row } from "../model.ts";
import { foldText } from "../values.ts";
import { chunk } from "../view/paste.ts";
import type { DatabaseUI } from "./context.tsx";

/** Save text as a file through a temporary link (no layout, no global queries). */
export function downloadText(
  doc: Document,
  name: string,
  text: string,
  type = "text/csv;charset=utf-8",
): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = doc.createElement("a");
  a.href = url;
  a.download = name;
  a.rel = "noopener";
  doc.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Ask for a CSV file (a temporary file input; resolves to `null` when canceled). */
export function pickCsv(doc: Document): Promise<File | null> {
  return new Promise((resolve) => {
    const input = doc.createElement("input");
    input.type = "file";
    input.accept = ".csv,.tsv,text/csv,text/tab-separated-values,text/plain";
    input.addEventListener("change", () => resolve(input.files?.[0] ?? null), { once: true });
    input.addEventListener("cancel", () => resolve(null), { once: true });
    input.click();
  });
}

/** Export the rows the view currently shows (all loaded rows, visible fields, in view order). */
export function exportView(ui: DatabaseUI, fields: readonly Field[], rows: readonly Row[]): string {
  return exportCsv(fields, rows, ui.ctx);
}

/** Result of {@link importCsv}. */
export interface ImportResult {
  readonly imported: number;
  readonly truncated: boolean;
  readonly cancelled: boolean;
}

/**
 * Import CSV text into the database: header names are matched to existing fields (case/diacritics-insensitive); unmatched
 * columns become new fields with an inferred type; rows are created 100 at a time with progress and cancellation, as one
 * undo step.
 */
export async function importCsv(
  ui: DatabaseUI,
  text: string,
  progress: (done: number, total: number) => void,
  signal: AbortSignal,
): Promise<ImportResult> {
  const table = parseCsv(text);
  const [header = [], ...body] = table.rows;
  const byName = new Map(ui.fields.map((f) => [foldText(f.name, ui.ctx.locale), f]));
  const mapped: Field[] = [];
  const toCreate: Field[] = [];
  const inferred = inferFields(table.rows, () => `f${Math.random().toString(36).slice(2, 8)}`);
  header.forEach((name, col) => {
    const hit = byName.get(foldText(name.trim(), ui.ctx.locale));
    if (hit) mapped[col] = hit;
    else {
      const field = inferred[col] as Field; // as-ok: one per header cell
      toCreate.push(field);
      mapped[col] = field;
    }
  });
  if (toCreate.length > 0 && ui.can("editSchema"))
    await ui.adapter.updateSchema(
      ui.databaseId,
      toCreate.map((field) => ({ op: "addField", field })),
    );
  const usable = mapped.map((f) => f);
  let done = 0;
  let cancelled = false;
  await ui.history.batch(async () => {
    for (const group of chunk(body, 100)) {
      if (signal.aborted) {
        cancelled = true;
        break;
      }
      for (const line of group) {
        await ui.history.createRow(cellsFromStrings(usable, line, ui.ctx));
        done++;
      }
      progress(done, body.length);
    }
  });
  return { imported: done, truncated: table.truncated, cancelled };
}
