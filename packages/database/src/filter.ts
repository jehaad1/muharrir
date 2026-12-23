import type {
  CellValue,
  Field,
  FilterCondition,
  FilterGroup,
  FilterOp,
  RelativeRange,
  Row,
} from "./model.ts";
import {
  cellOf,
  cellText,
  computedType,
  dateSpan,
  type FormulaErrorValue,
  foldText,
  isEmpty,
  isFormulaError,
  toTime,
  type ValueContext,
} from "./values.ts";

const DAY = 86_400_000;

/** Operators that make sense for a field type (the filter UI offers exactly these). */
export function operatorsFor(field: Field): readonly FilterOp[] {
  const empties: FilterOp[] = ["isEmpty", "isNotEmpty"];
  switch (field.type) {
    case "number":
    case "rating":
      return ["eq", "neq", "gt", "gte", "lt", "lte", ...empties];
    case "select":
      return ["is", "isNot", "hasAny", "hasNone", ...empties];
    case "multiSelect":
      return ["hasAny", "hasAll", "hasNone", ...empties];
    case "date":
    case "createdAt":
    case "updatedAt":
      return ["is", "before", "after", "onOrBefore", "onOrAfter", "within", ...empties];
    case "checkbox":
      return ["checked", "unchecked"];
    case "files":
      return empties;
    case "relation":
      return ["hasAny", "hasAll", "hasNone", ...empties];
    case "formula":
    case "rollup": {
      const kind = computedType(field);
      return kind === "number"
        ? ["eq", "neq", "gt", "gte", "lt", "lte", ...empties]
        : kind === "boolean"
          ? ["checked", "unchecked"]
          : kind === "date"
            ? ["is", "before", "after", "within", ...empties]
            : ["is", "isNot", "contains", "notContains", ...empties];
    }
    default:
      return ["is", "isNot", "contains", "notContains", "startsWith", "endsWith", ...empties];
  }
}

/** Start of the UTC day containing `t`. */
const startOfDay = (t: number): number => Math.floor(t / DAY) * DAY;

/** Inclusive [from, to] window of a relative range (`past 7 days` ends today, `next 1 month` starts today). */
export function relativeWindow(range: RelativeRange, now: number): [number, number] {
  const today = startOfDay(now);
  const shift = (base: number, sign: 1 | -1): number => {
    const d = new Date(base);
    const n = range.n * sign;
    if (range.unit === "day") return base + n * DAY;
    if (range.unit === "week") return base + n * 7 * DAY;
    if (range.unit === "month") d.setUTCMonth(d.getUTCMonth() + n);
    else d.setUTCFullYear(d.getUTCFullYear() + n);
    return d.getTime();
  };
  return range.dir === "past"
    ? [shift(today, -1), today + DAY - 1]
    : [today, shift(today, 1) + DAY - 1];
}

const asNumber = (v: unknown): number | null => {
  if (typeof v === "number") return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return null;
};

const asTime = (v: unknown): number | null => {
  if (typeof v === "string") {
    const t = toTime(v);
    return Number.isNaN(t) ? null : t;
  }
  return null;
};

const asIds = (v: unknown): readonly string[] =>
  Array.isArray(v) ? v.map(String) : v === null || v === undefined || v === "" ? [] : [String(v)];

const VALUELESS: readonly FilterOp[] = ["isEmpty", "isNotEmpty", "checked", "unchecked"];

/** A condition whose value has not been filled in yet filters nothing (like a freshly added row in the filter editor). */
export function isIncomplete(cond: FilterCondition): boolean {
  if (VALUELESS.includes(cond.op)) return false;
  const v = cond.value;
  return v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0);
}

/** Does one cell value pass one condition? Errors only match `isNotEmpty`. */
export function matchesCondition(
  field: Field,
  value: CellValue | FormulaErrorValue,
  cond: FilterCondition,
  ctx: ValueContext,
): boolean {
  const op = cond.op;
  const empty = isEmpty(value);
  if (op === "isEmpty") return empty;
  if (op === "isNotEmpty") return !empty;
  if (op === "checked") return value === true;
  if (op === "unchecked") return value !== true;
  if (isFormulaError(value)) return false;
  const arg = cond.value;

  switch (field.type) {
    case "number":
    case "rating":
    case "rollup":
    case "formula": {
      const kind = computedType(field);
      if (
        (field.type === "formula" || field.type === "rollup") &&
        kind !== "number" &&
        kind !== "date"
      )
        break;
      if (kind === "date") return matchesDate(value, cond, ctx);
      const a = asNumber(value);
      const b = asNumber(arg);
      if (a === null || b === null) return op === "neq";
      return op === "eq"
        ? a === b
        : op === "neq"
          ? a !== b
          : op === "gt"
            ? a > b
            : op === "gte"
              ? a >= b
              : op === "lt"
                ? a < b
                : op === "lte"
                  ? a <= b
                  : false;
    }
    case "select":
    case "multiSelect":
    case "relation": {
      const have = asIds(value);
      const want = asIds(arg);
      switch (op) {
        case "is":
          return (
            want.length > 0 && have.length === want.length && want.every((w) => have.includes(w))
          );
        case "isNot":
          return !(
            want.length > 0 &&
            have.length === want.length &&
            want.every((w) => have.includes(w))
          );
        case "hasAny":
          return want.some((w) => have.includes(w));
        case "hasAll":
          return want.every((w) => have.includes(w));
        case "hasNone":
          return !want.some((w) => have.includes(w));
        default:
          return false;
      }
    }
    case "date":
    case "createdAt":
    case "updatedAt":
      return matchesDate(value, cond, ctx);
    case "checkbox":
      return false;
    default:
      break;
  }

  // Text-like: folded comparison so "Cafe" finds "Café" and Arabic letter forms match (same rules as find).
  const text = foldText(cellText(field, value, ctx), ctx.locale);
  const needle = foldText(String(arg ?? ""), ctx.locale);
  switch (op) {
    case "is":
      return text === needle;
    case "isNot":
      return text !== needle;
    case "contains":
      return text.includes(needle);
    case "notContains":
      return !text.includes(needle);
    case "startsWith":
      return text.startsWith(needle);
    case "endsWith":
      return text.endsWith(needle);
    default:
      return false;
  }
}

function matchesDate(
  value: CellValue | FormulaErrorValue,
  cond: FilterCondition,
  ctx: ValueContext,
): boolean {
  const span = dateSpan(value);
  if (!span) return false;
  const [from, to] = span;
  if (cond.op === "within") {
    const range = cond.value as RelativeRange | undefined; // as-ok: shape documented on FilterCondition
    if (!range || typeof range !== "object") return false;
    const [lo, hi] = relativeWindow(range, ctx.now);
    return from <= hi && to >= lo; // ranges overlap the window
  }
  const target = asTime(cond.value);
  if (target === null) return false;
  const day = startOfDay(target);
  switch (cond.op) {
    case "is":
      return from < day + DAY && to >= day;
    case "before":
      return from < day;
    case "after":
      return to >= day + DAY;
    case "onOrBefore":
      return from < day + DAY;
    case "onOrAfter":
      return to >= day;
    default:
      return false;
  }
}

/**
 * Does the row pass the filter tree? An empty AND group passes, an empty OR group passes too (no conditions = no filter).
 * Conditions on a removed field are ignored (they must not hide every row).
 */
export function matchesFilter(
  row: Row,
  group: FilterGroup | undefined,
  fields: ReadonlyMap<string, Field>,
  ctx: ValueContext,
): boolean {
  if (!group || group.items.length === 0) return true;
  const results: boolean[] = [];
  for (const item of group.items) {
    if (item.kind === "group") {
      if (item.items.length === 0) continue;
      results.push(matchesFilter(row, item, fields, ctx));
      continue;
    }
    const field = fields.get(item.field);
    if (!field || isIncomplete(item)) continue;
    results.push(matchesCondition(field, cellOf(row, field, ctx), item, ctx));
  }
  if (results.length === 0) return true;
  return group.mode === "and" ? results.every(Boolean) : results.some(Boolean);
}
