import type { Field, Row } from "../model.ts";
import { cellOf, isEmpty, isFormulaError } from "../values.ts";
import { CellView } from "./cell-view.tsx";
import { useDatabaseUI } from "./context.tsx";

/** A bare number says nothing about what it counts: outside the table's columns it carries its field's name. */
const needsName = (f: Field): boolean =>
  f.type === "number" ||
  (f.type === "formula" && f.resultType === "number") ||
  (f.type === "rollup" && f.fn !== "earliest" && f.fn !== "latest");

/**
 * One property of a row outside the table (list rows, cards). Only what says something is shown: no empty values, no
 * unticked boxes and no failed formulas (the table column says what is wrong with them); a ticked box reads as its
 * field's name, a number is preceded by it.
 */
export function PropView({
  row,
  field,
  className,
}: {
  readonly row: Row;
  readonly field: Field;
  readonly className: string;
}): React.JSX.Element | null {
  const { ctx, t, users } = useDatabaseUI();
  const value = cellOf(row, field, ctx);
  if (isFormulaError(value) || isEmpty(value)) return null;
  if (typeof value === "boolean")
    return value ? (
      <span className={className} data-type={field.type} dir="auto">
        <span aria-hidden="true">✓</span> {field.name}
      </span>
    ) : null;
  return (
    <span className={className} data-type={field.type}>
      {needsName(field) ? (
        <span className="muharrir-db-prop__name" dir="auto">
          {field.name}{" "}
        </span>
      ) : null}
      <CellView field={field} value={value} ctx={ctx} t={t} users={users} />
    </span>
  );
}
