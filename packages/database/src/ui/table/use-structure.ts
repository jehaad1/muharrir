import type { Field, FieldId, Row } from "../../model.ts";
import { moveVisible } from "../../view/model.ts";
import type { DatabaseUI } from "../context.tsx";
import { type RowStructure, useRowStructure } from "../row-structure.ts";

/** The structural edits of the table: the shared row-count edits plus reordering a column (a view edit). */
export function useTableStructure(
  ui: DatabaseUI,
  vfields: readonly Field[],
  dataRows: readonly Row[],
  trimmable: boolean,
  focusRow: (id: string | null) => void,
): RowStructure & { readonly reorderField: (field: FieldId, to: number) => void } {
  const { view, editView, t, announce } = ui;
  const rows = useRowStructure(ui, dataRows, trimmable, focusRow);
  return {
    ...rows,
    reorderField: (field, to) => {
      const name = vfields.find((f) => f.id === field)?.name ?? "";
      editView(moveVisible(view, field, to));
      announce(t("database.column.moved", { name, n: to + 1 }));
    },
  };
}
