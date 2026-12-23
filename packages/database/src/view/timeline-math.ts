import type { CellValue } from "../model.ts";
import {
  DAY,
  dayStart,
  isoDay,
  resizeDateCell,
  shiftDateCell,
  spanOfCell,
} from "./calendar-math.ts";

/** Timeline zoom levels. */
export type Zoom = "hour" | "day" | "week" | "month" | "quarter" | "year";

/** Pixels per day at each zoom level (the bar area scrolls horizontally). */
export const PX_PER_DAY: Readonly<Record<Zoom, number>> = {
  hour: 960,
  day: 44,
  week: 14,
  month: 4.5,
  quarter: 1.6,
  year: 0.5,
};

/** Zoom levels in order (zoom in = previous). */
export const ZOOMS: readonly Zoom[] = ["hour", "day", "week", "month", "quarter", "year"];

/** Mapping between days and pixels. */
export interface Scale {
  /** Day start at x = 0. */
  readonly origin: number;
  readonly pxPerDay: number;
}

/** x of a day start. */
export const xOf = (scale: Scale, ms: number): number =>
  ((ms - scale.origin) / DAY) * scale.pxPerDay;

/** Day start at a given x. */
export const msAt = (scale: Scale, x: number): number =>
  dayStart(scale.origin + Math.round(x / scale.pxPerDay) * DAY);

/** Geometry of a bar for an inclusive day span (never narrower than a few pixels so one-day bars stay grabbable). */
export function barGeometry(
  scale: Scale,
  span: { start: number; end: number },
): { x: number; width: number } {
  return {
    x: xOf(scale, span.start),
    width: Math.max(6, ((span.end - span.start) / DAY + 1) * scale.pxPerDay),
  };
}

/** Visible range of days: all spans plus today, with padding (so there is room to drag past the ends). */
export function domainOf(
  spans: readonly { start: number; end: number }[],
  today: number,
  padDays: number,
): { from: number; to: number } {
  let from = today;
  let to = today;
  for (const s of spans) {
    from = Math.min(from, s.start);
    to = Math.max(to, s.end);
  }
  return { from: dayStart(from - padDays * DAY), to: dayStart(to + padDays * DAY) };
}

/** A tick on the time axis. */
export interface Tick {
  readonly ms: number;
  readonly label: string;
  /** Month / year boundaries are drawn stronger. */
  readonly major: boolean;
}

/** Tick marks for a range at a zoom level (labels in the viewer's locale; Gregorian). */
export function ticksFor(zoom: Zoom, from: number, to: number, locale: string): readonly Tick[] {
  const fmt = (o: Intl.DateTimeFormatOptions): Intl.DateTimeFormat =>
    new Intl.DateTimeFormat(locale, { timeZone: "UTC", ...o });
  const day = fmt({ day: "numeric" });
  const month = fmt({ month: "short" });
  const year = fmt({ year: "numeric" });
  const hour = fmt({ hour: "numeric" });
  const out: Tick[] = [];
  for (let t = dayStart(from); t <= to; t += DAY) {
    const d = new Date(t);
    if (zoom === "hour") {
      // A tick every three hours; the date is above them (`periodsFor`).
      for (let h = 0; h < 24; h += 3) {
        const ms = t + h * 3_600_000;
        out.push({ ms, label: hour.format(ms), major: h === 0 });
      }
      continue;
    }
    const first = d.getUTCDate() === 1;
    const jan = first && d.getUTCMonth() === 0;
    if (zoom === "day") out.push({ ms: t, label: day.format(t), major: first });
    else if (zoom === "week") {
      if (d.getUTCDay() === 1) out.push({ ms: t, label: day.format(t), major: false });
    } else if (zoom === "month") {
      if (first) out.push({ ms: t, label: month.format(t), major: jan });
    } else if (zoom === "quarter") {
      if (first && d.getUTCMonth() % 3 === 0)
        out.push({
          ms: t,
          label: `Q${Math.floor(d.getUTCMonth() / 3) + 1} ${year.format(t)}`,
          major: jan,
        });
    } else if (jan) out.push({ ms: t, label: year.format(t), major: true });
  }
  return out;
}

/** What the ticks belong to, shown above them: its name stays at the start of the visible days while it lasts. */
export interface Period {
  readonly from: number;
  readonly to: number;
  readonly label: string;
}

/**
 * The days over the hours, the months over days and weeks, the years over months; the first one is the one the range
 * starts in. Quarters and years say it on every tick, so they have none.
 */
export function periodsFor(
  zoom: Zoom,
  from: number,
  to: number,
  locale: string,
): readonly Period[] {
  if (zoom === "quarter" || zoom === "year") return [];
  const name = new Intl.DateTimeFormat(locale, {
    timeZone: "UTC",
    ...(zoom === "hour"
      ? { month: "short", day: "numeric" }
      : zoom === "month"
        ? { year: "numeric" }
        : { month: "short", year: "numeric" }),
  });
  const next = (ms: number): number => {
    const d = new Date(ms);
    if (zoom === "hour") return dayStart(ms) + DAY;
    return zoom === "month"
      ? Date.UTC(d.getUTCFullYear() + 1, 0, 1)
      : Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
  };
  const out: Period[] = [];
  for (let at = from; at < to; at = next(at))
    out.push({ from: at, to: Math.min(next(at), to), label: name.format(at) });
  return out;
}

/** Whole days a pointer moved: the sign flips in RTL, where time runs right-to-left. */
export function daysMoved(dxPx: number, scale: Scale, dir: "ltr" | "rtl"): number {
  const days = (dxPx * (dir === "rtl" ? -1 : 1)) / scale.pxPerDay;
  return Math.sign(days) * Math.round(Math.abs(days)); // symmetric: dragging back by the same distance returns to 0
}

/** Minutes a pointer moved at the hour zoom, snapped to the 15-minute grid (mirrored in RTL). */
export function minutesMoved(dxPx: number, scale: Scale, dir: "ltr" | "rtl"): number {
  const raw = (dxPx * (dir === "rtl" ? -1 : 1)) / (scale.pxPerDay / 1440);
  return Math.sign(raw) * Math.round(Math.abs(raw) / 15) * 15;
}

/** Label for a bar (accessible name): the span in the viewer's locale. */
export function spanLabel(span: { start: number; end: number }, locale: string): string {
  const f = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" });
  return span.start === span.end
    ? f.format(span.start)
    : `${f.format(span.start)} → ${f.format(span.end)}`;
}

/** ISO range of a span (for editing inputs). */
export const spanIso = (span: { start: number; end: number }): { start: string; end: string } => ({
  start: isoDay(span.start),
  end: isoDay(span.end),
});

/** What a bar edit changes. */
export type BarEdit = "move" | "start" | "end";

/**
 * The cell updates for dragging a bar (or pressing Alt+Arrow) by `days`. With one date field (a range cell) the cell is
 * shifted / resized; with separate start and end fields the matching field moves, and an edge never crosses the other.
 *
 * @example
 * planBarEdit({ kind: "end", days: 2, startField: "s", endField: "e", start: "2026-03-01", end: "2026-03-03" }) // { e: "2026-03-05" }
 * @since 1.0.0
 */
export function planBarEdit(input: {
  readonly kind: BarEdit;
  readonly days: number;
  readonly startField: string;
  readonly endField: string | null;
  readonly start: CellValue;
  readonly end: CellValue;
}): Readonly<Record<string, CellValue>> {
  const { kind, days, startField, endField, start, end } = input;
  if (endField === null || endField === startField) {
    if (kind === "move") return { [startField]: shiftDateCell(start, days) };
    return { [startField]: resizeDateCell(start, days, kind) };
  }
  if (kind === "move")
    return { [startField]: shiftDateCell(start, days), [endField]: shiftDateCell(end, days) };
  const s = spanOfCell(start);
  const e = spanOfCell(end);
  if (kind === "start") {
    const limit = e?.end;
    const next = shiftDateCell(start, days);
    const nextSpan = spanOfCell(next);
    return {
      [startField]:
        limit !== undefined && nextSpan && nextSpan.start > limit ? isoDay(limit) : next,
    };
  }
  const floor = s?.start;
  const next = shiftDateCell(end, days);
  const nextSpan = spanOfCell(next);
  return {
    [endField]: floor !== undefined && nextSpan && nextSpan.end < floor ? isoDay(floor) : next,
  };
}
