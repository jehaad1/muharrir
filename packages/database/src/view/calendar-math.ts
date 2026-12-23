import type { CellValue, DateValue } from "../model.ts";
import { dateSpan, toTime } from "../values.ts";
import { zoneClock } from "./time-math.ts";

/** One day in milliseconds. */
export const DAY = 86_400_000;

/** Calendar systems the month grid can show (any `Intl` calendar works; these are the documented ones). */
export type CalendarSystem = "gregory" | "islamic-umalqura" | "persian" | "hebrew" | "buddhist";

/** Start of the UTC day containing `ms`. */
export const dayStart = (ms: number): number => Math.floor(ms / DAY) * DAY;

/** ISO date (`YYYY-MM-DD`) of a day start. */
export const isoDay = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/**
 * Memo of the (immutable) `Intl` formatters: building one costs ~50 µs and a month grid asks hundreds of times.
 * Per-call construction made the property test time out under load.
 */
// module-state-ok: memo of immutable Intl.DateTimeFormat objects keyed by calendar (no per-editor meaning)
const FORMATTERS = new Map<CalendarSystem, Intl.DateTimeFormat>();
function formatterFor(calendar: CalendarSystem): Intl.DateTimeFormat {
  let f = FORMATTERS.get(calendar);
  if (!f) {
    f = new Intl.DateTimeFormat("en-u-nu-latn", {
      calendar,
      timeZone: "UTC",
      year: "numeric",
      month: "numeric",
      day: "numeric",
    });
    FORMATTERS.set(calendar, f);
  }
  return f;
}

/** Year / month / day of an instant in a calendar (Latin digits, UTC) — used for arithmetic, never for display. */
export function partsOf(
  ms: number,
  calendar: CalendarSystem,
): { year: number; month: number; day: number } {
  const fmt = formatterFor(calendar);
  const out = { year: 0, month: 0, day: 0 };
  for (const p of fmt.formatToParts(ms)) {
    if (p.type === "year") out.year = Number.parseInt(p.value, 10);
    else if (p.type === "month") out.month = Number.parseInt(p.value, 10) || out.month;
    else if (p.type === "day") out.day = Number.parseInt(p.value, 10);
  }
  return out;
}

/** The calendar a locale uses by default for the calendar view (Arabic UI → Umm al-Qura only when asked for). */
export function calendarFor(configured: string | undefined): CalendarSystem {
  return configured === "islamic-umalqura" ||
    configured === "persian" ||
    configured === "hebrew" ||
    configured === "buddhist"
    ? configured
    : "gregory";
}

/** First day of the week for a locale: 1 = Monday … 7 = Sunday (`Intl.Locale` week info, with sensible fallbacks). */
export function weekStartFor(locale: string, configured?: number): number {
  if (configured !== undefined && configured >= 1 && configured <= 7) return configured;
  try {
    const loc = new Intl.Locale(locale) as Intl.Locale & {
      weekInfo?: { firstDay: number };
      getWeekInfo?: () => { firstDay: number };
    };
    const info = loc.getWeekInfo?.() ?? loc.weekInfo;
    if (info?.firstDay) return info.firstDay;
  } catch {
    // fall through to the regional default
  }
  return /^(ar|fa|he)\b/.test(locale) ? 6 : /^(en-US|en$|ja|ko|zh|he|pt-BR)/.test(locale) ? 7 : 1;
}

/** Weekday of a day start: 1 = Monday … 7 = Sunday. */
export const weekdayOf = (ms: number): number => ((new Date(ms).getUTCDay() + 6) % 7) + 1;

/** Start of the week containing `ms` (weeks begin on `weekStart`: 1 = Monday … 7 = Sunday). */
export function startOfWeek(ms: number, weekStart: number): number {
  const back = (weekdayOf(ms) - weekStart + 7) % 7;
  return dayStart(ms) - back * DAY;
}

/** First day, length and the calendar's month number/year of the month containing `ms`. */
export function monthBounds(
  ms: number,
  calendar: CalendarSystem,
): { first: number; length: number; month: number; year: number } {
  const p = partsOf(ms, calendar);
  const first = dayStart(ms) - (p.day - 1) * DAY;
  let length = p.day;
  for (let i = 1; i <= 32; i++) {
    const next = partsOf(dayStart(ms) + i * DAY, calendar);
    if (next.month !== p.month || next.year !== p.year) break;
    length = next.day;
  }
  return { first, length, month: p.month, year: p.year };
}

/** First day of the previous (`-1`) / next (`+1`) month. */
export function shiftMonth(ms: number, calendar: CalendarSystem, step: -1 | 1): number {
  const b = monthBounds(ms, calendar);
  return step === 1 ? b.first + b.length * DAY : monthBounds(b.first - DAY, calendar).first;
}

/** A day of the month grid. */
export interface GridDay {
  readonly ms: number;
  readonly inMonth: boolean;
  /** Day number in the calendar (for display). */
  readonly day: number;
}

/** Whole weeks covering the month (6 rows at most). */
export function monthGrid(
  anchor: number,
  calendar: CalendarSystem,
  weekStart: number,
): readonly (readonly GridDay[])[] {
  const b = monthBounds(anchor, calendar);
  const start = startOfWeek(b.first, weekStart);
  const end = startOfWeek(b.first + (b.length - 1) * DAY, weekStart) + 6 * DAY;
  const weeks: GridDay[][] = [];
  for (let t = start; t <= end; t += 7 * DAY) {
    weeks.push(
      Array.from({ length: 7 }, (_, i) => {
        const ms = t + i * DAY;
        const p = partsOf(ms, calendar);
        return { ms, inMonth: p.month === b.month && p.year === b.year, day: p.day };
      }),
    );
  }
  return weeks;
}

/** An event on the calendar: an inclusive span of days. */
export interface CalEvent {
  readonly id: string;
  readonly start: number;
  readonly end: number;
}

const dayOfIso = (iso: string, zone: string | undefined): number | null => {
  const t = toTime(iso);
  if (Number.isNaN(t)) return null;
  // A datetime belongs to the day it falls on for the VIEWER; a date-only value is a calendar date as it is.
  return zone && /T\d{2}:\d{2}/.test(iso) ? zoneClock(t, zone).day : dayStart(t);
};

/**
 * The inclusive day span of a date cell, or `null` when it has no valid date. With a `zone`, datetimes land on the
 * viewer's calendar day (23:30Z is already tomorrow in Riyadh); without one they land on their UTC day.
 */
export function spanOfCell(value: CellValue, zone?: string): { start: number; end: number } | null {
  const span = dateSpan(value);
  if (!span) return null;
  if (zone) {
    const startIso = typeof value === "string" ? value : (value as DateValue).start; // as-ok: dateSpan succeeded on a string or range
    const endIso =
      typeof value === "object" && value !== null && !Array.isArray(value)
        ? (value as DateValue).end
        : undefined; // as-ok: range
    const a = dayOfIso(startIso, zone);
    const b = endIso ? dayOfIso(endIso, zone) : a;
    if (a !== null) return { start: a, end: Math.max(a, b ?? a) };
  }
  return { start: dayStart(span[0]), end: Math.max(dayStart(span[0]), dayStart(span[1])) };
}

/** One bar segment inside a week row. */
export interface Segment<E extends CalEvent = CalEvent> {
  readonly event: E;
  /** 0-based columns, inclusive. */
  readonly startCol: number;
  readonly endCol: number;
  readonly lane: number;
  /** The event continues before / after this week (draw open ends). */
  readonly openStart: boolean;
  readonly openEnd: boolean;
}

/**
 * Lay events out on one week: each event becomes a segment clipped to the week; segments are packed into lanes
 * (longest and earliest first), so a multi-day event keeps one lane across the days it covers.
 *
 * @example
 * layoutWeek([{ id: "a", start: mon, end: wed }], mon, 7)
 * @since 1.0.0
 */
export function layoutWeek<E extends CalEvent>(
  events: readonly E[],
  weekFirst: number,
  cols = 7,
): readonly Segment<E>[] {
  const weekLast = weekFirst + (cols - 1) * DAY;
  const inWeek = events
    .filter((e) => e.start <= weekLast && e.end >= weekFirst)
    .sort((a, b) => a.start - b.start || b.end - a.end || (a.id < b.id ? -1 : 1));
  const lanes: number[] = []; // last occupied column per lane
  return inWeek.map((event) => {
    const startCol = Math.max(0, Math.round((event.start - weekFirst) / DAY));
    const endCol = Math.min(cols - 1, Math.round((event.end - weekFirst) / DAY));
    let lane = lanes.findIndex((last) => last < startCol);
    if (lane < 0) lane = lanes.length;
    lanes[lane] = endCol;
    return {
      event,
      startCol,
      endCol,
      lane,
      openStart: event.start < weekFirst,
      openEnd: event.end > weekLast,
    };
  });
}

/** Events hidden by the lane limit, per column (the "+N more" counts) and which events they are. */
export function overflowOf<E extends CalEvent>(
  segments: readonly Segment<E>[],
  maxLanes: number,
  cols = 7,
): readonly (readonly E[])[] {
  const out: E[][] = Array.from({ length: cols }, () => []);
  for (const s of segments)
    if (s.lane >= maxLanes) for (let c = s.startCol; c <= s.endCol; c++) out[c]?.push(s.event);
  return out;
}

const shiftIso = (iso: string, days: number): string => {
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return isoDay(toTime(iso) + days * DAY);
  const t = Date.parse(iso);
  return Number.isNaN(t) ? iso : new Date(t + days * DAY).toISOString();
};

/** Move a date cell by whole days, keeping time of day and range length (drag to reschedule). */
export function shiftDateCell(value: CellValue, days: number): CellValue {
  if (days === 0) return value;
  if (typeof value === "string") return shiftIso(value, days);
  if (value && typeof value === "object" && !Array.isArray(value) && "start" in value) {
    const v = value as DateValue; // as-ok: narrowed by `in`
    return { start: shiftIso(v.start, days), ...(v.end ? { end: shiftIso(v.end, days) } : {}) };
  }
  return value;
}

/** Date cell with its end moved (timeline resize), never before the start. */
export function resizeDateCell(value: CellValue, days: number, edge: "start" | "end"): CellValue {
  const span = spanOfCell(value);
  if (!span) return value;
  const start = edge === "start" ? Math.min(span.start + days * DAY, span.end) : span.start;
  const end = edge === "end" ? Math.max(span.end + days * DAY, span.start) : span.end;
  return start === end ? isoDay(start) : { start: isoDay(start), end: isoDay(end) };
}
