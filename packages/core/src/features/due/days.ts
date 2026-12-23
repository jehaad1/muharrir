/**
 * Day phrases to calendar days in the reader's local wall time ("tomorrow", "next tue", "بعد يومين", "12/10").
 */
import { fold, MONTHS, NUM_WORDS, P, WEEKDAYS } from "./lexicon.ts";

/** What a reading needs besides the words. */
export interface DueContext {
  readonly now: Date;
  /** First day of the week, 0 Sunday to 6 Saturday. */
  readonly weekStart: number;
  /** Working days; the weekend is the rest. */
  readonly workweek: readonly number[];
  /** How "12/10" reads; `null` when the reader's order is unknown (both are offered, none is guessed). */
  readonly order: "dmy" | "mdy" | null;
}

/** The start of `d`'s day (local). */
export const day0 = (d: Date): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate());
/** `d` plus `n` calendar days (local, DST-safe). */
export const addDays = (d: Date, n: number): Date =>
  new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
/**
 * The first day of the weekend for a set of working days: the first rest day after a working day (Monday to Friday:
 * Saturday; Sunday to Thursday: Friday). Saturday when the week has no such day.
 *
 * @example
 * weekendStart([0, 1, 2, 3, 4]); // 5 (Friday)
 * @since 1.0.0
 */
export const weekendStart = (workweek: readonly number[]): number =>
  [0, 1, 2, 3, 4, 5, 6].find((d) => !workweek.includes(d) && workweek.includes((d + 6) % 7)) ?? 6;

const nextWeekday = (from: Date, wd: number): Date =>
  addDays(from, (((wd - from.getDay()) % 7) + 7) % 7);
const startOfWeek = (now: Date, start: number): Date =>
  addDays(now, -((((now.getDay() - start) % 7) + 7) % 7));
const addMonths = (d: Date, n: number): Date => {
  const last = new Date(d.getFullYear(), d.getMonth() + n + 1, 0).getDate();
  return new Date(d.getFullYear(), d.getMonth() + n, Math.min(d.getDate(), last));
};
const index = (table: readonly (readonly [string, number])[], word: string): number | null =>
  table.find((t) => t[0] === fold(word))?.[1] ?? null;
/** A count in digits or words ("3", "two", "a"), or `null`. */
export const num = (raw: string): number | null => {
  const t = fold(raw);
  return /^[0-9]+$/u.test(t) ? Number(t) : (NUM_WORDS.find((n) => n[0] === t)?.[1] ?? null);
};
const unitOf = (raw: string | undefined): "day" | "week" | "month" | "year" => {
  const u = fold(raw ?? "");
  if (/week|اسبوع|اسابيع|^w$/u.test(u)) return "week";
  if (/month|شهر|اشهر/u.test(u)) return "month";
  if (/year|سنه|سنوات/u.test(u)) return "year";
  return "day";
};
const MAX_DAYS = 36_500;
const after = (now: Date, n: number, unit: "day" | "week" | "month" | "year"): Date | null => {
  if (!Number.isFinite(n) || n > MAX_DAYS) return null;
  if (unit === "week") return addDays(now, n * 7);
  if (unit === "month") return n > 1200 ? null : addMonths(now, n);
  if (unit === "year") return n > 100 ? null : addMonths(now, n * 12);
  return addDays(now, n);
};
/** A calendar date, or `null` when the day does not exist ("31 jun"); without a year, rolled forward once passed. */
function calendarDate(now: Date, y: number | null, m: number, d: number): Date | null {
  const year = y ?? now.getFullYear();
  const at = new Date(year, m, d);
  if (at.getMonth() !== m || at.getDate() !== d) return null;
  if (y === null && at < day0(now)) {
    const next = new Date(year + 1, m, d);
    return next.getMonth() === m ? next : null;
  }
  return at;
}
function nextMonthDay(now: Date, day: number): Date | null {
  if (day < 1 || day > 31) return null;
  for (let i = 0; i < 13; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() + i, day);
    if (d.getDate() === day && d >= day0(now)) return d;
  }
  return null;
}

type Days = readonly Date[];
const one = (d: Date | null): Days => (d ? [d] : []);
const DUAL: Readonly<Record<string, "day" | "week" | "month">> = {
  يومين: "day",
  اسبوعين: "week",
  شهرين: "month",
};

/** Named days: today, tomorrow, the weekend, next week … (`null`: not one of them). */
function named(p: string, now: Date, ctx: DueContext): Days | null {
  if (P.today.test(p)) return [now];
  if (P.yesterday.test(p)) return [addDays(now, -1)];
  if (P.afterTomorrow.test(p)) return [addDays(now, 2)];
  if (P.tomorrow.test(p)) return [addDays(now, 1)];
  if (P.eom.test(p)) return [new Date(now.getFullYear(), now.getMonth() + 1, 0)];
  if (P.weekend.test(p)) {
    return [nextWeekday(now, weekendStart(ctx.workweek))];
  }
  if (P.nextWeek.test(p)) return [addDays(startOfWeek(now, ctx.weekStart), 7)];
  if (P.nextMonth.test(p)) return [addMonths(now, 1)];
  return null;
}

/** Counted spans: "in 3 days", "3d", "بعد يومين", "بعد أسبوع". */
function counted(p: string, now: Date): Days | null {
  const rel = P.rel.exec(p);
  if (rel) {
    const first = rel[1] ?? "";
    const dual = DUAL[first];
    const n = dual ? 2 : num(first);
    if (n !== null) return one(after(now, n, dual ?? unitOf(rel[2])));
  }
  const short = P.short.exec(p);
  if (short) return one(after(now, Number(short[1]), unitOf(short[2])));
  const relOne = P.relOne.exec(p);
  return relOne ? one(after(now, 1, unitOf(relOne[1]))) : null;
}

/** Weekdays: alone the coming one (today counts), "next <day>" the one in next week. */
function weekday(p: string, now: Date, ctx: DueContext): Days | null {
  const next = P.nextWd.exec(p);
  const wdNext = next ? index(WEEKDAYS, next[1] ?? next[2] ?? "") : null;
  if (wdNext !== null)
    return [
      addDays(startOfWeek(now, ctx.weekStart), 7 + ((((wdNext - ctx.weekStart) % 7) + 7) % 7)),
    ];
  const plain = P.thisWd.exec(p);
  const wd = plain ? index(WEEKDAYS, plain[1] ?? "") : null;
  return wd === null ? null : [nextWeekday(now, wd)];
}

/** Calendar dates: "the 5th", "dec 10", "10 dec 2027", ISO, and numeric "12/10" in the reader's order. */
function calendar(p: string, now: Date, ctx: DueContext): Days | null {
  const ord = P.ord.exec(p);
  if (ord) {
    const d = Number(ord[1]);
    const m = ord[2] ? index(MONTHS, ord[2]) : null;
    return ord[2]
      ? m === null
        ? []
        : one(calendarDate(now, null, m, d))
      : one(nextMonthDay(now, d));
  }
  const dm = P.dayMonth.exec(p);
  const md = dm ? null : P.monthDay.exec(p);
  if (dm || md) {
    const [d, m, y] = dm ? [dm[1], dm[2], dm[3]] : [md?.[2], md?.[1], md?.[3]];
    const month = index(MONTHS, m ?? "");
    return month === null ? [] : one(calendarDate(now, y ? Number(y) : null, month, Number(d)));
  }
  const iso = P.iso.exec(p);
  if (iso) return one(calendarDate(now, Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])));
  const n = P.numeric.exec(p);
  return n ? numeric(n, now, ctx) : null;
}

function numeric(n: RegExpExecArray, now: Date, ctx: DueContext): Days {
  const [a, b] = [Number(n[1]), Number(n[2])];
  const y = n[3] ? (n[3].length === 2 ? 2000 + Number(n[3]) : Number(n[3])) : null;
  const dmy = calendarDate(now, y, b - 1, a);
  const mdy = calendarDate(now, y, a - 1, b);
  if (ctx.order === "dmy" || (!mdy && dmy)) return one(dmy);
  if (ctx.order === "mdy" || (!dmy && mdy)) return one(mdy);
  return a === b ? one(dmy) : [dmy, mdy].filter((d): d is Date => d !== null);
}

/**
 * A day phrase to its day(s): one, two for a numeric date of unknown order, none when not a day.
 *
 * @example
 * resolveDay("next tue", ctx); // [Tue of next week]
 * @since 1.0.0
 */
export function resolveDay(phrase: string, ctx: DueContext): readonly Date[] {
  const p = fold(phrase);
  const now = day0(ctx.now);
  return (
    named(p, now, ctx) ?? calendar(p, now, ctx) ?? counted(p, now) ?? weekday(p, now, ctx) ?? []
  );
}
