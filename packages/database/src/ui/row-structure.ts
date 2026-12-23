import type { CellValue, Row } from "../model.ts";
import type { DatabaseUI } from "./context.tsx";

const blank = (value: CellValue | undefined): boolean =>
  value === undefined ||
  value === null ||
  value === "" ||
  (Array.isArray(value) && value.length === 0);

/** Is the row completely empty (the only kind an inward drag of the "+" bar may remove)? */
export const rowIsBlank = (row: Row): boolean => Object.values(row.values).every(blank);

/** What {@link useRowStructure} returns. */
export interface RowStructure {
  /** Rows at the end that are completely empty (a drag back removes up to that many). */
  readonly trailingEmpty: number;
  readonly addRows: (count: number) => void;
  readonly trimRows: (count: number) => void;
}

/**
 * The row-count edits the "+" bar shares across views: add several rows in ONE history step (one undo), remove the
 * EMPTY rows at the end (never a row with content). Every edit announces its outcome. `focusRow` receives the new row's
 * id when exactly one row was added (so it can start editing); `trimmable` is off for grouped views.
 */
export function useRowStructure(
  ui: DatabaseUI,
  rows: readonly Row[],
  trimmable: boolean,
  focusRow: (id: string | null) => void,
): RowStructure {
  const { history, t, announce } = ui;
  let trailingEmpty = 0;
  if (trimmable)
    for (let i = rows.length - 1; i >= 0; i--) {
      const row = rows[i];
      if (!row || !rowIsBlank(row)) break;
      trailingEmpty++;
    }
  return {
    trailingEmpty,
    addRows: (count) => {
      void history
        .batch(async () => {
          const ids: string[] = [];
          for (let k = 0; k < count; k++) ids.push(await history.createRow({}));
          return ids;
        })
        .then((ids) => {
          focusRow(count === 1 ? (ids[0] ?? null) : null); // several at once: no edit mode
          announce(count === 1 ? t("database.row.added") : t("database.row.addedMany", { count }));
        });
    },
    trimRows: (count) => {
      const victims = rows.slice(rows.length - Math.min(count, trailingEmpty));
      if (victims.length === 0) {
        announce(t("database.row.trimBlocked"));
        return;
      }
      void history
        .deleteRows(victims)
        .then(() => announce(t("database.row.removedMany", { count: victims.length })));
    },
  };
}
