import {
  type Env,
  equal,
  Fail,
  isDate,
  isList,
  MAX_LIST,
  MAX_TEXT,
  num,
  text,
  truthy,
  typeName,
  type Val,
} from "./value.ts";

const DAY = 86_400_000;

/** A built-in function: arity bounds + implementation (lazy ones — `if`, `ifs`, `and`, `or` — live in the evaluator). */
export interface FunctionDef {
  readonly sig: string;
  readonly doc: string;
  readonly group: "math" | "text" | "date" | "logic" | "list";
  readonly min: number;
  readonly max: number;
  readonly run: (args: readonly Val[], env: Env) => Val;
}

const str = (v: Val, env: Env): string => text(v, env.locale);
const date = (v: Val, what: string): number => {
  if (isDate(v)) return v.date;
  throw new Fail("#TYPE", `${what} needs a date, got ${typeName(v)}.`);
};
const nums = (args: readonly Val[], what: string): number[] =>
  (args.length === 1 && isList(args[0] ?? null) ? (args[0] as readonly Val[]) : args).map((v) =>
    num(v, what),
  ); // as-ok: checked by isList
const cp = (s: string): string[] => Array.from(s);

const shiftMonths = (ms: number, months: number): number => {
  const d = new Date(ms);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last)); // Jan 31 + 1 month = Feb 28/29, not March 3
  return d.getTime();
};

const UNIT_MS: Readonly<Record<string, number>> = {
  minutes: 60_000,
  hours: 3_600_000,
  days: DAY,
  weeks: 7 * DAY,
};
const unitOf = (v: Val): string => {
  const u = typeof v === "string" ? (v.endsWith("s") ? v : `${v}s`) : "";
  if (u in UNIT_MS || u === "months" || u === "years") return u;
  throw new Fail("#ERR", 'Unit must be "minutes", "hours", "days", "weeks", "months" or "years".');
};

const def = (
  group: FunctionDef["group"],
  sig: string,
  doc: string,
  min: number,
  max: number,
  run: FunctionDef["run"],
): FunctionDef => ({ group, sig, doc, min, max, run });

/** The function library (English names; documented in docs/internals/database.md §5). */
export const FUNCTIONS: Readonly<Record<string, FunctionDef>> = {
  // math
  sum: def("math", "sum(a, b, …) | sum(list)", "Add numbers.", 1, 100, (a) =>
    nums(a, "sum").reduce((x, y) => x + y, 0),
  ),
  round: def(
    "math",
    "round(x, digits?)",
    "Round to a number of decimals (default 0).",
    1,
    2,
    (a) => {
      const f = 10 ** Math.trunc(num(a[1] ?? 0, "round digits"));
      return Math.round((num(a[0] ?? null, "round") + Number.EPSILON) * f) / f;
    },
  ),
  abs: def("math", "abs(x)", "Absolute value.", 1, 1, (a) => Math.abs(num(a[0] ?? null, "abs"))),
  min: def("math", "min(a, b, …) | min(list)", "Smallest number.", 1, 100, (a) =>
    Math.min(...nums(a, "min")),
  ),
  max: def("math", "max(a, b, …) | max(list)", "Largest number.", 1, 100, (a) =>
    Math.max(...nums(a, "max")),
  ),
  floor: def("math", "floor(x)", "Round down.", 1, 1, (a) =>
    Math.floor(num(a[0] ?? null, "floor")),
  ),
  ceil: def("math", "ceil(x)", "Round up.", 1, 1, (a) => Math.ceil(num(a[0] ?? null, "ceil"))),
  pow: def(
    "math",
    "pow(base, exponent)",
    "Power.",
    2,
    2,
    (a) => num(a[0] ?? null, "pow") ** num(a[1] ?? null, "pow"),
  ),
  sqrt: def("math", "sqrt(x)", "Square root.", 1, 1, (a) => {
    const x = num(a[0] ?? null, "sqrt");
    if (x < 0) throw new Fail("#NUM", "sqrt of a negative number.");
    return Math.sqrt(x);
  }),
  toNumber: def(
    "math",
    "toNumber(text)",
    "Read a number from text (empty on failure).",
    1,
    1,
    (a) => {
      const v = a[0] ?? null;
      if (typeof v === "number") return v;
      const n =
        typeof v === "string" && v.trim() !== "" ? Number(v.replace(/[,\s]/g, "")) : Number.NaN;
      return Number.isFinite(n) ? n : null;
    },
  ),
  // text
  concat: def("text", "concat(a, b, …)", "Join values as text.", 1, 100, (a, e) =>
    a.map((v) => str(v, e)).join(""),
  ),
  length: def(
    "text",
    "length(text | list)",
    "Number of characters (or list items).",
    1,
    1,
    (a, e) =>
      isList(a[0] ?? null) ? (a[0] as readonly Val[]).length : cp(str(a[0] ?? null, e)).length,
  ), // as-ok: checked by isList
  lower: def("text", "lower(text)", "Lower-case (locale aware).", 1, 1, (a, e) =>
    str(a[0] ?? null, e).toLocaleLowerCase(e.locale),
  ),
  upper: def("text", "upper(text)", "Upper-case (locale aware).", 1, 1, (a, e) =>
    str(a[0] ?? null, e).toLocaleUpperCase(e.locale),
  ),
  replace: def(
    "text",
    "replace(text, find, with)",
    "Replace every occurrence (plain text, not a pattern).",
    3,
    3,
    (a, e) => {
      const find = str(a[1] ?? null, e);
      const out =
        find === ""
          ? str(a[0] ?? null, e)
          : str(a[0] ?? null, e)
              .split(find)
              .join(str(a[2] ?? null, e));
      if (out.length > MAX_TEXT) throw new Fail("#LIMIT", "Text became too long.");
      return out;
    },
  ),
  contains: def(
    "text",
    "contains(text | list, value)",
    "Does the text contain the value (or the list the item)?",
    2,
    2,
    (a, e) => {
      const [h, n] = [a[0] ?? null, a[1] ?? null];
      return isList(h) ? h.some((x) => equal(x, n)) : str(h, e).includes(str(n, e));
    },
  ),
  slice: def(
    "text",
    "slice(text, start, end?)",
    "Part of a text by character position (0-based, end excluded).",
    2,
    3,
    (a, e) =>
      cp(str(a[0] ?? null, e))
        .slice(
          Math.trunc(num(a[1] ?? null, "slice")),
          a[2] === undefined ? undefined : Math.trunc(num(a[2], "slice")),
        )
        .join(""),
  ),
  format: def("text", "format(value)", "Value as text in the viewer's locale.", 1, 1, (a, e) =>
    str(a[0] ?? null, e),
  ),
  join: def("list", "join(list, separator?)", "Join list items.", 1, 2, (a, e) => {
    const l = a[0] ?? null;
    return (isList(l) ? l : [l])
      .map((x) => str(x, e))
      .join(a[1] === undefined ? ", " : str(a[1], e));
  }),
  count: def("list", "count(list)", "Number of items.", 1, 1, (a) =>
    isList(a[0] ?? null) ? (a[0] as readonly Val[]).length : a[0] === null ? 0 : 1,
  ), // as-ok: checked by isList
  empty: def("logic", "empty(value)", "Is the value empty?", 1, 1, (a) => {
    const v = a[0] ?? null;
    return v === null || v === "" || (isList(v) && v.length === 0);
  }),
  not: def("logic", "not(value)", "Negation.", 1, 1, (a) => !truthy(a[0] ?? null)),
  // date
  now: def("date", "now()", "The current moment.", 0, 0, (_a, e) => ({ date: e.now })),
  today: def("date", "today()", "The current day (midnight UTC).", 0, 0, (_a, e) => ({
    date: Math.floor(e.now / DAY) * DAY,
  })),
  dateAdd: def(
    "date",
    "dateAdd(date, amount, unit)",
    'Add time ("days", "weeks", "months", …).',
    3,
    3,
    (a) => {
      const t = date(a[0] ?? null, "dateAdd");
      const n = Math.trunc(num(a[1] ?? null, "dateAdd"));
      const unit = unitOf(a[2] ?? null);
      if (unit === "months") return { date: shiftMonths(t, n) };
      if (unit === "years") return { date: shiftMonths(t, n * 12) };
      return { date: t + n * (UNIT_MS[unit] ?? 0) };
    },
  ),
  dateBetween: def(
    "date",
    "dateBetween(a, b, unit)",
    "a − b in whole units (negative when a is earlier).",
    3,
    3,
    (a) => {
      const [x, y] = [date(a[0] ?? null, "dateBetween"), date(a[1] ?? null, "dateBetween")];
      const unit = unitOf(a[2] ?? null);
      if (unit === "months" || unit === "years") {
        const dx = new Date(x);
        const dy = new Date(y);
        const months =
          (dx.getUTCFullYear() - dy.getUTCFullYear()) * 12 + dx.getUTCMonth() - dy.getUTCMonth();
        const whole =
          shiftMonths(y, months) > x && months > 0
            ? months - 1
            : shiftMonths(y, months) < x && months < 0
              ? months + 1
              : months;
        return unit === "months" ? whole : Math.trunc(whole / 12);
      }
      return Math.trunc((x - y) / (UNIT_MS[unit] ?? 1));
    },
  ),
  formatDate: def(
    "date",
    "formatDate(date, pattern?)",
    'Format a date: "short", "medium", "long" or a pattern with YYYY MM DD HH mm.',
    1,
    2,
    (a, e) => {
      const t = date(a[0] ?? null, "formatDate");
      const p = a[1] === undefined ? "medium" : str(a[1], e);
      if (p === "short" || p === "medium" || p === "long")
        return new Intl.DateTimeFormat(e.locale, { dateStyle: p, timeZone: "UTC" }).format(t);
      const d = new Date(t);
      const two = (n: number): string => String(n).padStart(2, "0");
      return p
        .replace("YYYY", String(d.getUTCFullYear()))
        .replace("MM", two(d.getUTCMonth() + 1))
        .replace("DD", two(d.getUTCDate()))
        .replace("HH", two(d.getUTCHours()))
        .replace("mm", two(d.getUTCMinutes()));
    },
  ),
  year: def("date", "year(date)", "Year.", 1, 1, (a) =>
    new Date(date(a[0] ?? null, "year")).getUTCFullYear(),
  ),
  month: def(
    "date",
    "month(date)",
    "Month (1–12).",
    1,
    1,
    (a) => new Date(date(a[0] ?? null, "month")).getUTCMonth() + 1,
  ),
  day: def("date", "day(date)", "Day of the month.", 1, 1, (a) =>
    new Date(date(a[0] ?? null, "day")).getUTCDate(),
  ),
  weekday: def(
    "date",
    "weekday(date)",
    "Day of the week: Monday = 1 … Sunday = 7.",
    1,
    1,
    (a) => ((new Date(date(a[0] ?? null, "weekday")).getUTCDay() + 6) % 7) + 1,
  ),
};

/** Guard for list-producing functions. */
export const checkList = (l: readonly Val[]): readonly Val[] => {
  if (l.length > MAX_LIST) throw new Fail("#LIMIT", "List became too long.");
  return l;
};
