import { operatorsFor } from "../filter.ts";
import type { Field, FilterCondition, FilterGroup, FilterOp, RelativeRange } from "../model.ts";
import { computedType } from "../values.ts";

/** Which input a condition needs. */
export type ValueKind =
  | "none"
  | "text"
  | "number"
  | "option"
  | "options"
  | "rows"
  | "date"
  | "relative";

/** The editor a (field, operator) pair needs for its value. */
export function valueKind(field: Field, op: FilterOp): ValueKind {
  if (op === "isEmpty" || op === "isNotEmpty" || op === "checked" || op === "unchecked")
    return "none";
  if (op === "within") return "relative";
  switch (field.type) {
    case "number":
    case "rating":
      return "number";
    case "select":
    case "multiSelect":
      return op === "is" || op === "isNot" ? "option" : "options";
    case "relation":
      return "rows";
    case "date":
    case "createdAt":
    case "updatedAt":
      return "date";
    case "formula":
    case "rollup": {
      const kind = computedType(field);
      return kind === "number"
        ? "number"
        : kind === "date"
          ? "date"
          : kind === "boolean"
            ? "none"
            : "text";
    }
    case "checkbox":
      return "none";
    default:
      return "text";
  }
}

/** A sensible starting value for a kind. */
export function defaultValue(kind: ValueKind): unknown {
  switch (kind) {
    case "relative":
      return { dir: "past", n: 7, unit: "day" } satisfies RelativeRange;
    case "options":
    case "rows":
      return [];
    case "number":
      return 0;
    default:
      return "";
  }
}

/** Switch the operator, keeping the value when the editor stays the same, resetting it otherwise. */
export function withOperator(field: Field, cond: FilterCondition, op: FilterOp): FilterCondition {
  const same = valueKind(field, cond.op) === valueKind(field, op);
  return { ...cond, op, value: same ? cond.value : defaultValue(valueKind(field, op)) };
}

/** Switch the field: first operator that fits, empty value. */
export function withField(field: Field): FilterCondition {
  const op = operatorsFor(field)[0] ?? "is";
  return { kind: "condition", field: field.id, op, value: defaultValue(valueKind(field, op)) };
}

/** An empty AND group. */
export const emptyGroup = (): FilterGroup => ({ kind: "group", mode: "and", items: [] });

/** Immutable update of the item at `path` (indexes from the root group); `null` removes it. */
export function editAt(
  root: FilterGroup,
  path: readonly number[],
  next: FilterCondition | FilterGroup | null,
): FilterGroup {
  const [head, ...rest] = path;
  if (head === undefined) return next && next.kind === "group" ? next : root;
  const items = [...root.items];
  if (rest.length === 0) {
    if (next === null) items.splice(head, 1);
    else items[head] = next;
  } else {
    const child = items[head];
    if (child?.kind === "group") items[head] = editAt(child, rest, next);
  }
  return { ...root, items };
}

/** Append an item to the group at `path`. */
export function addAt(
  root: FilterGroup,
  path: readonly number[],
  item: FilterCondition | FilterGroup,
): FilterGroup {
  if (path.length === 0) return { ...root, items: [...root.items, item] };
  const [head, ...rest] = path;
  const items = [...root.items];
  const child = items[head as number]; // as-ok: path from the editor
  if (child?.kind === "group") items[head as number] = addAt(child, rest, item); // as-ok: path from the editor
  return { ...root, items };
}

/** Number of conditions in a tree (the badge on the Filter button). */
export function countConditions(group: FilterGroup | undefined): number {
  return group
    ? group.items.reduce((n, i) => n + (i.kind === "group" ? countConditions(i) : 1), 0)
    : 0;
}
