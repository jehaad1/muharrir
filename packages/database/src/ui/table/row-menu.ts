import type { MenuEntry } from "@muharrir/react";
import type { DatabaseUI } from "../context.tsx";

/** What the menu of a table row offers this viewer (empty when nothing is allowed). */
export function rowMenuItems(
  { can, onOpenRow, readOnly, t }: DatabaseUI,
  row: { readonly id: string },
): MenuEntry[] {
  const editable = can("updateRow") && !readOnly;
  const items: MenuEntry[] = [
    ...(onOpenRow ? [{ id: "open", label: t("database.row.open") }] : []),
    ...(editable
      ? [
          { id: "above", label: t("database.row.insertAbove") },
          { id: "below", label: t("database.row.insertBelow") },
          { id: "duplicate", label: t("database.row.duplicate") },
        ]
      : []),
    ...(can("deleteRow")
      ? [
          { kind: "separator", id: "sep" } as const,
          { id: "delete", label: t("database.row.delete") },
        ]
      : []),
  ];
  return row.id === "" ? items.filter((e) => !("id" in e)) : items;
}
