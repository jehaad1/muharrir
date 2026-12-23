import type { AggregateValue } from "../aggregate.ts";
import type { AggregateFn, Field } from "../model.ts";
import { cellText, dateText, type ValueContext } from "../values.ts";

/** Text of a footer summary: counts as integers, percents as %, numbers in the field's format, dates localized. */
export function formatAggregate(
  fn: AggregateFn,
  field: Field,
  value: AggregateValue,
  ctx: ValueContext,
): string {
  if (value === null) return "";
  if (fn === "earliest" || fn === "latest")
    return typeof value === "string" ? dateText(value, ctx.locale, false) : "";
  if (fn === "percentEmpty" || fn === "percentFilled" || fn === "percentChecked")
    return new Intl.NumberFormat(ctx.locale, { style: "percent", maximumFractionDigits: 1 }).format(
      Number(value),
    );
  if (fn === "count" || fn === "countEmpty" || fn === "countFilled")
    return new Intl.NumberFormat(ctx.locale).format(Number(value));
  if (
    field.type === "number" ||
    field.type === "rating" ||
    field.type === "formula" ||
    field.type === "rollup"
  )
    return typeof value === "number"
      ? cellText(
          field.type === "formula" || field.type === "rollup"
            ? ({ ...field, type: "number" } as Field)
            : field,
          value,
          ctx,
        )
      : String(value); // as-ok: formula numeric result formats like a number
  return String(value);
}
