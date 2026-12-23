import { useCallback, useRef, useState } from "react";
import { parseCsv } from "../../csv.ts";
import type { CellValue, Field, Row } from "../../model.ts";
import { cellOf, cellText, isFormulaError } from "../../values.ts";
import { chunk, planPaste, rowsToTsv } from "../../view/paste.ts";
import type { DatabaseUI } from "../context.tsx";

/** Row-level operations of the grid (menu actions, copy, paste, delete) as plain async functions. */
export function useRowActions(
  ui: DatabaseUI,
  fields: readonly Field[],
  dataRows: readonly Row[],
): {
  readonly insert: (row: Row, where: "above" | "below") => Promise<string | undefined>;
  readonly duplicate: (row: Row) => Promise<void>;
  readonly remove: (rows: readonly Row[]) => Promise<void>;
  readonly copyText: (rows: readonly Row[], cell: { row: number; col: number } | null) => string;
  readonly paste: (text: string, at: { row: number; col: number }) => Promise<void>;
  readonly pasting: { readonly done: number; readonly total: number } | null;
  readonly cancelPaste: () => void;
} {
  const { history, ctx, announce, t } = ui;
  const [pasting, setPasting] = useState<{ done: number; total: number } | null>(null);
  const cancelled = useRef(false);

  const insert = useCallback(
    async (row: Row, where: "above" | "below") => {
      const id = await history.createRow(
        {},
        where === "above" ? { before: row.id } : { after: row.id },
      );
      announce(t("database.row.added"));
      return id;
    },
    [history, announce, t],
  );
  const duplicate = useCallback(
    async (row: Row) => {
      const values: Record<string, CellValue> = {};
      for (const f of fields)
        if (f.type !== "formula" && f.type !== "rollup" && row.values[f.id] !== undefined)
          values[f.id] = row.values[f.id] as CellValue; // as-ok: key present
      await history.createRow(values, { after: row.id });
      announce(t("database.row.added"));
    },
    [history, fields, announce, t],
  );
  const remove = useCallback(
    async (rows: readonly Row[]) => {
      if (rows.length === 0) return;
      await history.deleteRows(rows);
      announce(t("database.row.deleted", { count: rows.length }));
    },
    [history, announce, t],
  );
  const copyText = useCallback(
    (rows: readonly Row[], cell: { row: number; col: number } | null) => {
      if (rows.length > 0) return rowsToTsv(fields, rows, ctx, true);
      const row = cell ? dataRows[cell.row] : undefined;
      const field = cell ? fields[cell.col] : undefined;
      if (!row || !field) return "";
      const v = cellOf(row, field, ctx);
      return isFormulaError(v) ? v.error : cellText(field, v, ctx);
    },
    [fields, ctx, dataRows],
  );
  const paste = useCallback(
    async (text: string, at: { row: number; col: number }) => {
      const matrix = /[\t\n\r]/.test(text) ? parseCsv(text, "\t").rows : [[text]];
      const plan = planPaste(fields, dataRows, matrix, at.row, at.col, ctx);
      const total = plan.updates.length + plan.creates.length;
      if (total === 0) return;
      cancelled.current = false;
      let done = 0;
      await history.batch(async () => {
        for (const u of plan.updates) {
          const row = dataRows.find((r) => r.id === u.rowId);
          if (row) await history.updateRow(row, u.patch);
          done++;
        }
        for (const group of chunk(plan.creates, 100)) {
          if (cancelled.current) break;
          if (total > 100) setPasting({ done, total });
          for (const values of group) {
            await history.createRow(values);
            done++;
          }
        }
      });
      setPasting(null);
      announce(t("database.row.pasted", { count: done }));
    },
    [fields, dataRows, ctx, history, announce, t],
  );
  return {
    insert,
    duplicate,
    remove,
    copyText,
    paste,
    pasting,
    cancelPaste: () => (cancelled.current = true),
  };
}
