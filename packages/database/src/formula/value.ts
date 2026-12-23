/** A date inside a formula (epoch ms, UTC). Distinct from numbers so `date - date` and `format` know what they have. */
export interface DateVal {
  readonly date: number;
}

/** What formulas compute with. */
export type Val = number | string | boolean | null | DateVal | readonly Val[];

/** Machine-readable failure codes shown in cells (`#CYCLE`, `#DIV/0`, …). */
export type FormulaCode =
  | "#ERR"
  | "#NAME"
  | "#TYPE"
  | "#DIV/0"
  | "#NUM"
  | "#CYCLE"
  | "#LIMIT"
  | "#REF";

/** Internal control flow of the evaluator; always caught at the cell boundary and turned into a value. */
export class Fail extends Error {
  readonly code: FormulaCode;
  readonly pos: number;
  constructor(code: FormulaCode, message: string, pos = 0) {
    super(message);
    this.code = code;
    this.pos = pos;
  }
}

/** Runtime of one evaluation (one cell). */
export interface Env {
  /** Value of the field named `name` (throws `Fail("#REF")` for unknown names). */
  readonly prop: (name: string) => Val;
  readonly now: number;
  readonly locale: string;
  /** Remaining node evaluations (decremented; hitting 0 is `#LIMIT`). */
  steps: number;
}

/** Maximum node evaluations per cell. */
export const MAX_STEPS = 20_000;
/** Maximum length of a computed text. */
export const MAX_TEXT = 100_000;
/** Maximum list length. */
export const MAX_LIST = 5_000;

export const isDate = (v: Val): v is DateVal =>
  typeof v === "object" && v !== null && !Array.isArray(v) && "date" in v;
export const isList = (v: Val): v is readonly Val[] => Array.isArray(v);

/** Human name of a value's type, for error messages. */
export function typeName(v: Val): string {
  if (v === null) return "empty";
  if (isDate(v)) return "date";
  if (isList(v)) return "list";
  return typeof v;
}

/** Number or `Fail("#TYPE")`; empty counts as 0 (like a blank cell in a sheet). */
export function num(v: Val, what: string, pos = 0): number {
  if (typeof v === "number") return v;
  if (v === null) return 0;
  throw new Fail("#TYPE", `${what} needs a number, got ${typeName(v)}.`, pos);
}

/** Text of any value (formats like `format()` without options). */
export function text(v: Val, locale: string): string {
  if (v === null) return "";
  if (typeof v === "string") return v;
  if (typeof v === "number")
    return new Intl.NumberFormat(locale, { maximumFractionDigits: 12 }).format(v);
  if (typeof v === "boolean") return v ? "true" : "false";
  if (isDate(v))
    return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(v.date);
  return v.map((x) => text(x, locale)).join(", ");
}

/** Truthiness: false, 0, "", empty and `[]` are false. */
export const truthy = (v: Val): boolean =>
  isList(v) ? v.length > 0 : isDate(v) ? true : Boolean(v);

/** Structural equality (dates by instant, lists element-wise). */
export function equal(a: Val, b: Val): boolean {
  if (isDate(a) && isDate(b)) return a.date === b.date;
  if (isList(a) && isList(b))
    return a.length === b.length && a.every((x, i) => equal(x, b[i] ?? null));
  if (a === null || b === null)
    return a === b || (a === "" && b === null) || (b === "" && a === null);
  return a === b;
}
