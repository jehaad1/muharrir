import type { Field, FieldId } from "../../model.ts";
import { COLUMN, cycleSort, setWidth, toggleVisible } from "../../view/model.ts";
import type { DatabaseUI } from "../context.tsx";
import type { ColumnAction } from "./header.tsx";

/** What the column header's actions need from the table view. */
export interface ColumnActionSinks {
  /** Live width preview while a resize drag is in progress (`{}` ends it). */
  readonly setLive: (live: Readonly<Record<string, number>>) => void;
  readonly openFieldDialog: (dialog: {
    fieldId: FieldId;
    mode: "edit" | "delete";
    anchor: HTMLElement;
  }) => void;
  /** Choose what the column's summary shows. */
  readonly openSummary: (menu: { field: FieldId; anchor: HTMLElement }) => void;
}

/** The sort / menu / resize handlers of the column headers (view edits through `editView`). */
export function useColumnActions(
  ui: DatabaseUI,
  vfields: readonly Field[],
  reorder: (field: FieldId, to: number) => void,
  sinks: ColumnActionSinks,
): {
  readonly onSort: (field: FieldId) => void;
  readonly onAction: (field: FieldId, action: ColumnAction, anchor: HTMLElement) => void;
  readonly onResize: (field: FieldId, width: number | null, commit: boolean) => void;
} {
  const { view, fields, editView } = ui;
  return {
    onSort: (field) => editView(cycleSort(view, field)),
    onAction: (field, action, anchor) => {
      const at = vfields.findIndex((f) => f.id === field);
      if (action === "sortAsc" || action === "sortDesc")
        editView({ ...view, sort: [{ field, dir: action === "sortAsc" ? "asc" : "desc" }] });
      else if (action === "sortNone")
        editView(cycleSort(cycleSort(cycleSort(view, field), field), field));
      else if (action === "hide") editView(toggleVisible(view, fields, field, false));
      else if (action === "freeze") editView({ ...view, frozenFields: at + 1 });
      else if (action === "unfreeze") editView({ ...view, frozenFields: 0 });
      else if (action === "moveBefore") reorder(field, at - 1);
      else if (action === "moveAfter") reorder(field, at + 1);
      else if (action === "summary") sinks.openSummary({ field, anchor });
      else sinks.openFieldDialog({ fieldId: field, mode: action, anchor });
    },
    onResize: (field, width, commit) => {
      if (width === null || commit) sinks.setLive({});
      if (width === null) return;
      if (!commit) {
        sinks.setLive({ [field]: Math.max(COLUMN.min, Math.min(COLUMN.max, width)) });
        return;
      }
      editView(setWidth(view, field, width));
    },
  };
}
