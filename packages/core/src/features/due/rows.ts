/**
 * The `@` menu's due rows (chunk): first a live preview of what the typed words mean ("Tomorrow · Sun, Dec 6"), then
 * quick picks narrowed by the words. A numeric date in an unknown order ("12/10") previews both days, never one guess.
 */
import { weekendStart } from "./days.ts";
import { type DueContext, fold, readPhrase, resolveDay } from "./parse.ts";
import { quickDays } from "./quick.ts";

/** One row of the `@` menu on a checklist item. */
export interface DueRow {
  readonly id: string;
  /** The day in words ("Tomorrow", "Tuesday"). */
  readonly label: string;
  /** The date (and time) it stands for ("Sun, Dec 6, 5:00 PM"). */
  readonly detail: string;
  /** `YYYY-MM-DD` or `YYYY-MM-DDTHH:mm`. */
  readonly value: string;
  /** The words the chip is written with. */
  readonly raw: string;
  /** The locale `label` and `detail` are written in (the `dateLocale` option, else the editor's language). */
  readonly lang: string;
  /** The reader's first day of the week (0 Sunday to 6 Saturday), for a calendar shown beside the rows. */
  readonly weekStart: number;
}

/** Quick picks: words in English and Arabic (both narrow the list; the editor's language writes the chip). */
const PICKS: readonly (readonly [string, string, boolean])[] = [
  ["today", "اليوم", true],
  ["tomorrow", "بكرة", true],
  ["weekend", "نهاية الأسبوع", true],
  ["next week", "الأسبوع الجاي", true],
  ["day after tomorrow", "بعد بكرة", false],
  ["monday", "الاثنين", false],
  ["tuesday", "الثلاثاء", false],
  ["wednesday", "الأربعاء", false],
  ["thursday", "الخميس", false],
  ["friday", "الجمعة", false],
  ["saturday", "السبت", false],
  ["sunday", "الأحد", false],
];
const MAX_ROWS = 6;
const MIN_PICKS = 4;
const MARKS = /[ً-ٰٟ]/gu;

const pad = (n: number): string => String(n).padStart(2, "0");
const iso = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

const dateOf = (value: string): Date => {
  const [y = 0, m = 1, d = 1] = value.slice(0, 10).split("-").map(Number);
  const [h = 0, min = 0] = value.length > 10 ? value.slice(11).split(":").map(Number) : [];
  return new Date(y, m - 1, d, h, min);
};

/**
 * A value in words for `lang`: the day ("Tomorrow", "الثلاثاء") and the date with its time ("Sun, Dec 6, 5:00 PM").
 *
 * @example
 * describeDue("2026-12-06T17:00", "en", new Date(2026, 11, 5)); // { label: "Tomorrow", detail: "Sun, Dec 6, 5:00 PM" }
 * @since 1.0.0
 */
export function describeDue(
  value: string,
  lang: string,
  now: Date,
): { label: string; detail: string } {
  const at = dateOf(value);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const days = Math.round(
    (new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime() - today.getTime()) / 864e5,
  );
  try {
    const name =
      Math.abs(days) <= 1
        ? new Intl.RelativeTimeFormat(lang, { numeric: "auto" }).format(days, "day")
        : new Intl.DateTimeFormat(lang, { weekday: "long" }).format(at);
    const detail = new Intl.DateTimeFormat(lang, {
      weekday: "short",
      month: "short",
      day: "numeric",
      ...(at.getFullYear() !== now.getFullYear() ? { year: "numeric" as const } : {}),
      ...(value.length > 10 ? { hour: "numeric" as const, minute: "2-digit" as const } : {}),
    }).format(at);
    const label = name.replace(MARKS, "");
    return { label: label.charAt(0).toLocaleUpperCase(lang) + label.slice(1), detail };
  } catch {
    return { label: value, detail: value };
  }
}

/**
 * The due rows for the words after an `@`: the preview of the words (two rows for "12/10" in an unknown order), then
 * the quick picks that start with them (with no words: today, tomorrow, the weekend, next week).
 *
 * @example
 * dueRows("tom", ctx, "en"); // [{ label: "Tomorrow", raw: "tom", … }, { label: "Tomorrow", raw: "tomorrow", … }]
 * @since 1.0.0
 */
export function dueRows(query: string, ctx: DueContext, lang: string): DueRow[] {
  const out: DueRow[] = [];
  const add = (value: string, raw: string, id: string): void => {
    if (out.some((r) => r.value === value) || out.length >= MAX_ROWS) return;
    out.push({
      id,
      value,
      raw,
      lang,
      weekStart: ctx.weekStart,
      ...describeDue(value, lang, ctx.now),
    });
  };
  const words = query.trim();
  const read = words ? readPhrase(words, ctx) : null;
  if (read) {
    add(read.value, read.text, "due-read");
    if (read.alt) add(read.alt, read.alt, "due-alt");
  }
  const typed = fold(words);
  const ar = lang.slice(0, 2) === "ar";
  for (const [en, arabic, base] of PICKS) {
    // With no words, the base picks come first; when some fall on one day (a Saturday's weekend is today), the next
    // days fill in, so a lone "@" always offers a few distinct days.
    if (
      typed
        ? !(fold(en).startsWith(typed) || fold(arabic).startsWith(typed))
        : !base && out.length >= MIN_PICKS
    )
      continue;
    const day = resolveDay(en, ctx)[0];
    if (!day) continue;
    add(iso(day), ar ? arabic : en, `due-${en}`);
  }
  return out;
}

/**
 * The date popover's tiles: Today, Tomorrow, Weekend and Next week, each on its own day in that fixed order (`quickDays`), with the date
 * as `detail`. Ids are `due-today`, `due-tomorrow`, `due-weekend` and `due-nextWeek`; the host names the tiles.
 *
 * @example
 * pickRows(ctx, "en"); // on Sat Dec 12, week from Sunday: Dec 12, Dec 13, Dec 19 (weekend), Dec 14 (next week)
 * @since 1.0.0
 */
export function pickRows(ctx: DueContext, lang: string): DueRow[] {
  const ar = lang.slice(0, 2) === "ar";
  return quickDays(ctx.now, ctx.weekStart, weekendStart(ctx.workweek)).map(({ id, date }) => {
    const value = iso(date);
    const en = id === "nextWeek" ? "next week" : id;
    const words = PICKS.find((p) => p[0] === en);
    return {
      id: `due-${id}`,
      value,
      raw: (ar ? words?.[1] : words?.[0]) ?? en,
      lang,
      weekStart: ctx.weekStart,
      ...describeDue(value, lang, ctx.now),
    };
  });
}
