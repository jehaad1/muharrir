import { operatorsFor } from "../filter.ts";
import type {
  AggregateFn,
  Field,
  FieldId,
  FilterCondition,
  FilterGroup,
  GroupSpec,
  Row,
  RowQuery,
  SortSpec,
  View,
  ViewId,
} from "../model.ts";
import type { RowGroup } from "../query.ts";

/** Per-viewer, unsaved additions on top of a saved view (docs/internals/database.md §1: "ephemeral unless Save to view"). */
export interface ViewOverlay {
  readonly filter?: FilterGroup;
  readonly sort?: readonly SortSpec[];
  readonly search?: string;
}

/** Default column width and bounds (px). */
export const COLUMN = { default: 180, min: 80, max: 720 } as const;

/** The field shown as a card / list title: the first text field, else the first field. */
export function titleFieldOf(fields: readonly Field[]): Field | undefined {
  return fields.find((f) => f.type === "text") ?? fields[0];
}

/** The view's fields in its own order; unknown ids (deleted fields) are skipped. */
export function visibleFieldsOf(view: View, fields: readonly Field[]): readonly Field[] {
  const map = new Map(fields.map((f) => [f.id, f]));
  return view.visibleFields.flatMap((id) => {
    const f = map.get(id);
    return f ? [f] : [];
  });
}

/** Saved view + the viewer's overlay (overlay conditions are AND-ed onto the saved filter). */
export function effectiveView(view: View, overlay: ViewOverlay | undefined): View {
  if (!overlay) return view;
  const filter: FilterGroup | undefined =
    overlay.filter && overlay.filter.items.length > 0
      ? view.filter && view.filter.items.length > 0
        ? { kind: "group", mode: "and", items: [view.filter, overlay.filter] }
        : overlay.filter
      : view.filter;
  return {
    ...view,
    ...(filter ? { filter } : {}),
    ...(overlay.sort && overlay.sort.length > 0 ? { sort: overlay.sort } : {}),
  };
}

/** The query a view runs (`limit` grows as the user scrolls). */
export function queryOf(
  view: View,
  overlay: ViewOverlay | undefined,
  limit: number,
  group?: GroupSpec,
): RowQuery {
  const v = effectiveView(view, overlay);
  const search = overlay?.search?.trim();
  const g = group ?? v.group;
  return {
    limit,
    ...(v.filter ? { filter: v.filter } : {}),
    ...(v.sort ? { sort: v.sort } : {}),
    ...(g ? { group: g } : {}),
    ...(search ? { search } : {}),
  };
}

/** Is the manual row order what the user sees (no sort)? Only then can rows be dragged to reorder. */
export const isManualOrder = (view: View, overlay?: ViewOverlay): boolean =>
  (effectiveView(view, overlay).sort ?? []).length === 0;

/** One line of a grouped table: a group header or a row. */
export type TableItem =
  | {
      readonly kind: "group";
      readonly key: string | null;
      readonly count: number;
      readonly collapsed: boolean;
    }
  | { readonly kind: "row"; readonly row: Row; readonly group: string | null };

/** Flatten groups for the virtual list (collapsed groups keep only their header). */
export function flattenGroups(
  groups: readonly RowGroup[],
  collapsed: ReadonlySet<string>,
): readonly TableItem[] {
  const items: TableItem[] = [];
  for (const g of groups) {
    const key = g.key ?? "";
    const isCollapsed = collapsed.has(key);
    items.push({ kind: "group", key: g.key, count: g.rows.length, collapsed: isCollapsed });
    if (!isCollapsed) for (const row of g.rows) items.push({ kind: "row", row, group: g.key });
  }
  return items;
}

// ---- view edits (pure: return a new View) -----------------------------------------------------------------

/** Click cycle of a column header sort: none → asc → desc → none (a single-key sort replaces the others). */
export function cycleSort(view: View, field: FieldId): View {
  const current = view.sort?.find((s) => s.field === field);
  const { sort: _drop, ...rest } = view;
  if (!current) return { ...rest, sort: [{ field, dir: "asc" }] };
  if (current.dir === "asc") return { ...rest, sort: [{ field, dir: "desc" }] };
  return rest;
}

/** Add / replace one sort key keeping the others (the sort popover). */
export function setSort(
  sort: readonly SortSpec[] | undefined,
  field: FieldId,
  dir: SortSpec["dir"] | null,
): readonly SortSpec[] {
  const rest = (sort ?? []).filter((s) => s.field !== field);
  return dir === null ? rest : [...rest, { field, dir }];
}

/** Show / hide one field (the view always keeps at least one field visible). */
export function toggleVisible(
  view: View,
  fields: readonly Field[],
  id: FieldId,
  show: boolean,
): View {
  const has = view.visibleFields.includes(id);
  if (show === has) return view;
  if (!show)
    return view.visibleFields.length <= 1
      ? view
      : { ...view, visibleFields: view.visibleFields.filter((f) => f !== id) };
  const order = fields.map((f) => f.id);
  const next = [...view.visibleFields, id].sort((a, b) => order.indexOf(a) - order.indexOf(b));
  return { ...view, visibleFields: next };
}

/** Move a visible field to `index` among the visible fields. */
export function moveVisible(view: View, id: FieldId, index: number): View {
  const list = view.visibleFields.filter((f) => f !== id);
  if (!view.visibleFields.includes(id)) return view;
  list.splice(Math.max(0, Math.min(list.length, index)), 0, id);
  return { ...view, visibleFields: list };
}

/** Column width in px, clamped; `fallback` is the width of a column nobody has resized. */
export const widthOf = (view: View, id: FieldId, fallback: number = COLUMN.default): number =>
  Math.max(COLUMN.min, Math.min(COLUMN.max, view.fieldWidths?.[id] ?? fallback));

/** Set a column width (clamped). */
export function setWidth(view: View, id: FieldId, width: number): View {
  return {
    ...view,
    fieldWidths: {
      ...view.fieldWidths,
      [id]: Math.round(Math.max(COLUMN.min, Math.min(COLUMN.max, width))),
    },
  };
}

/** Set / clear a footer summary. */
export function setSummary(view: View, id: FieldId, fn: AggregateFn | null): View {
  const summary = Object.fromEntries(Object.entries(view.summary ?? {}).filter(([k]) => k !== id));
  const { summary: _drop, ...rest } = view;
  return fn === null
    ? Object.keys(summary).length > 0
      ? { ...rest, summary }
      : rest
    : { ...rest, summary: { ...summary, [id]: fn } };
}

/** Edit one `config` entry. */
export const setConfig = (view: View, key: string, value: unknown): View => ({
  ...view,
  config: { ...view.config, [key]: value },
});

/** Read a string config entry (field ids, modes). */
export const configString = (view: View, key: string): string | undefined => {
  const v = view.config?.[key];
  return typeof v === "string" ? v : undefined;
};

/** A new, empty condition for a field (first operator that fits; empty value). */
export function newCondition(field: Field): FilterCondition {
  return { kind: "condition", field: field.id, op: operatorsFor(field)[0] ?? "is", value: "" };
}

/** A fresh view of a type with sensible defaults for the field set. */
export function newView(
  id: ViewId,
  name: string,
  type: View["type"],
  fields: readonly Field[],
): View {
  const select = fields.find((f) => f.type === "select");
  const date = fields.find((f) => f.type === "date");
  const base: View = { id, name, type, visibleFields: fields.map((f) => f.id) };
  if (type === "board" && select) return { ...base, group: { field: select.id } };
  if (type === "calendar" && date) return setConfig(base, "dateField", date.id);
  if (type === "timeline" && date)
    return setConfig(setConfig(base, "startField", date.id), "endField", date.id);
  if (type === "chart")
    return setConfig(setConfig(base, "kind", "bar"), "x", (select ?? fields[0])?.id ?? "");
  return base;
}
