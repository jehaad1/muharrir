import { isValidDate, localDate } from "./date-text.ts";

/** Parsed date candidate (shown as a preview chip before it is committed — never guessed, `docs/internals/edge-cases.md EC-DAT-03`). */
export interface DateCandidate {
  /** `YYYY-MM-DD` (all-day) or a UTC ISO datetime. */
  readonly value: string;
  readonly hasTime: boolean;
}

// Folded words (see `fold`), English and Arabic side by side: people type either, whatever the editor's language.
// module-state-ok: immutable lookups
const DAYS: ReadonlyMap<string, number> = /* @__PURE__ */ new Map([
  ["today", 0],
  ["now", 0],
  ["tomorrow", 1],
  ["tmrw", 1],
  ["yesterday", -1],
  ["next week", 7],
  ["اليوم", 0],
  ["غدا", 1],
  ["بكرة", 1],
  ["بكره", 1],
  ["بكرا", 1],
  ["امس", -1],
]);
const UNITS = /^(?:in|بعد) (\d{1,3}) (?:(days?|يوم|يوما|ايام)|weeks?|اسبوع|اسابيع)$/;
const WEEKDAYS =
  "sunday monday tuesday wednesday thursday friday saturday الاحد الاثنين الثلاثاء الاربعاء الخميس الجمعة السبت".split(
    " ",
  );

const addDays = (from: Date, days: number): Date => {
  const d = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  d.setDate(d.getDate() + days);
  return d;
};
const fold = (s: string): string =>
  s.normalize("NFKD").replace(/[ً-ٟ]/g, "").replace(/\s+/g, " ").trim().toLowerCase();

/** Days until the next `weekday` strictly after `from` (`next monday` on a Monday = +7). */
const untilWeekday = (from: Date, weekday: number): number =>
  ((weekday - from.getDay() + 6) % 7) + 1;

function dayOffset(text: string, now: Date): number | null {
  const t = fold(text);
  const day = DAYS.get(t);
  if (day !== undefined) return day;
  const rel = UNITS.exec(t);
  if (rel) return Number(rel[1]) * (rel[2] ? 1 : 7);
  const weekday = WEEKDAYS.indexOf(t.replace(/^(?:next|this|يوم) /, ""));
  return weekday >= 0 ? untilWeekday(now, weekday % 7) : null;
}

/**
 * Natural-language date for the `@` menu: `today`, `tomorrow`, `next monday`, `in 3 days`, `2025-03-01` (+ optional
 * `14:30`), and the Arabic equivalents (`اليوم`, `غداً`, `بعد 3 أيام`). Ambiguous input (`12/11`, `friday` is
 * resolved to the NEXT one, `3pm` alone) returns `null` rather than a guess; the UI previews the result before commit.
 * Both languages are read in every editor, so `_lang` changes nothing.
 * @example
 * ```tsx
 * import { parseDateText } from "@muharrir/core";
 *
 * parseDateText("tomorrow 14:30", new Date())?.value;
 * ```
 */
export function parseDateText(raw: string, now: Date, _lang = "en"): DateCandidate | null {
  const time = /\s+(\d{1,2}):(\d{2})$/.exec(raw);
  const text = time ? raw.slice(0, time.index) : raw;
  const hh = time ? Number(time[1]) : null;
  const mm = time ? Number(time[2]) : null;
  if (hh !== null && mm !== null && (hh > 23 || mm > 59)) return null;
  let day: string | null = null;
  const trimmed = text.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) day = isValidDate(trimmed) ? trimmed : null;
  else {
    const offset = dayOffset(trimmed, now);
    day = offset === null ? null : localDate(addDays(now, offset));
  }
  if (!day) return null;
  if (hh === null || mm === null) return { value: day, hasTime: false };
  const [y, mo, d] = day.split("-").map(Number) as [number, number, number]; // as-ok: validated shape
  return { value: new Date(y, mo - 1, d, hh, mm).toISOString(), hasTime: true };
}
