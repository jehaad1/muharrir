import type { Field } from "../model.ts";
import { optionLabel } from "../values.ts";
import type { DatabaseUI } from "./context.tsx";

/** Display text of a group key ("no value" for `null`, option label for selects, ✓ / — for checkboxes). */
export function groupLabel(
  field: Field | undefined,
  key: string | null,
  t: DatabaseUI["t"],
  titleOf?: DatabaseUI["ctx"]["titleOf"],
): string {
  if (key === null)
    return field ? t("database.board.noValue", { field: field.name }) : t("database.group.empty");
  if (!field) return key;
  if (field.type === "select" || field.type === "multiSelect") return optionLabel(field, key);
  if (field.type === "relation")
    return titleOf?.(field.target, key) ?? t("database.cell.linkedRow");
  if (field.type === "checkbox") return key === "true" ? "✓" : "—";
  return key;
}
