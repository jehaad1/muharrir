import type { AggregateFn, CellValue, Field, Row } from "./model.ts";
import {
  cellOf,
  computedType,
  dateStart,
  type FormulaErrorValue,
  isEmpty,
  isFormulaError,
  type ValueContext,
} from "./values.ts";

/** Which summary functions apply to a field type (the footer menu offers exactly these). */
export function aggregatesFor(field: Field): readonly AggregateFn[] {
  const common: AggregateFn[] = [
    "count",
    "countEmpty",
    "countFilled",
    "percentEmpty",
    "percentFilled",
  ];
  switch (field.type) {
    case "number":
    case "rating":
      return [...common, "sum", "avg", "min", "max", "median"];
    case "checkbox":
      return ["count", "percentChecked"];
    case "date":
    case "createdAt":
    case "updatedAt":
      return [...common, "earliest", "latest"];
    case "formula":
    case "rollup":
      return computedType(field) === "number"
        ? [...common, "sum", "avg", "min", "max", "median"]
        : computedType(field) === "date"
          ? [...common, "earliest", "latest"]
          : common;
    default:
      return common;
  }
}

/** A summary value: a number, an ISO date text (earliest/latest) or `null` when there is nothing to summarize. */
export type AggregateValue = number | string | null;

/**
 * Summarize a field over rows. Empty input never divides by zero (`null`); formula errors are skipped for
 * numeric functions (and counted as filled).
 *
 * @example
 * aggregate("sum", priceField, rows, ctx) // 42
 * @since 1.0.0
 */
export function aggregate(
  fn: AggregateFn,
  field: Field,
  rows: readonly Row[],
  ctx: ValueContext,
): AggregateValue {
  const values: (CellValue | FormulaErrorValue)[] = rows.map((r) => cellOf(r, field, ctx));
  const filled = values.filter((v) => !isEmpty(v)).length;
  switch (fn) {
    case "count":
      return values.length;
    case "countFilled":
      return filled;
    case "countEmpty":
      return values.length - filled;
    case "percentFilled":
      return values.length === 0 ? null : filled / values.length;
    case "percentEmpty":
      return values.length === 0 ? null : (values.length - filled) / values.length;
    case "percentChecked":
      return values.length === 0 ? null : values.filter((v) => v === true).length / values.length;
    case "earliest":
    case "latest": {
      const times = values
        .filter((v) => !isEmpty(v) && !isFormulaError(v))
        .map(dateStart)
        .filter((t) => !Number.isNaN(t));
      if (times.length === 0) return null;
      const t = fn === "earliest" ? Math.min(...times) : Math.max(...times);
      return new Date(t).toISOString().slice(0, 10);
    }
    default: {
      const nums = values.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
      if (nums.length === 0) return null;
      if (fn === "sum") return nums.reduce((a, b) => a + b, 0);
      if (fn === "avg") return nums.reduce((a, b) => a + b, 0) / nums.length;
      if (fn === "min") return nums.reduce((a, b) => (b < a ? b : a));
      if (fn === "max") return nums.reduce((a, b) => (b > a ? b : a));
      const sorted = [...nums].sort((a, b) => a - b);
      const mid = Math.floor(sorted.length / 2);
      const hi = sorted[mid] ?? 0;
      return sorted.length % 2 ? hi : ((sorted[mid - 1] ?? hi) + hi) / 2;
    }
  }
}
