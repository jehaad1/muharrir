import type { CellValue, DateValue } from "../model.ts";
import { toTime } from "../values.ts";

/** Minutes in a day. */
export const DAY_MINUTES = 1440;
/** Length of an event that has a start time but no end. */
export const DEFAULT_MINUTES = 60;
/** The shortest event the grid draws and the step of dragging / keyboard moves. */
export const SNAP_MINUTES = 15;

const MINUTE = 60_000;
const DAY = 86_400_000;

// module-state-ok: memo of immutable Intl.DateTimeFormat objects keyed by time zone (no per-editor meaning)
const ZONES = new Map<string, Intl.DateTimeFormat>();
function zoneFormat(zone: string): Intl.DateTimeFormat {
  let f = ZONES.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-u-nu-latn", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
    });
    ZONES.set(zone, f);
  }
  return f;
}

/** The viewer's own time zone (`UTC` where the platform cannot tell). */
export function viewerZone(): string {
  try {
    return new Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

/** Wall-clock parts of an instant in a zone. */
function wall(
  ms: number,
  zone: string,
): { y: number; mo: number; d: number; h: number; mi: number } {
  const out = { y: 0, mo: 1, d: 1, h: 0, mi: 0 };
  for (const p of zoneFormat(zone).formatToParts(ms)) {
    const n = Number.parseInt(p.value, 10);
    if (p.type === "year") out.y = n;
    else if (p.type === "month") out.mo = n;
    else if (p.type === "day") out.d = n;
    else if (p.type === "hour") out.h = n % 24;
    else if (p.type === "minute") out.mi = n;
  }
  return out;
}

/**
 * Where an instant falls on the viewer's calendar: `day` is the UTC midnight that stands for the zone's calendar date
 * (the same day identity the month grid uses), `minutes` the wall-clock minute of that day.
 *
 * @example
 * zoneClock(Date.parse("2026-03-10T23:30:00Z"), "Asia/Riyadh") // { day: 2026-03-11, minutes: 150 }
 * @since 1.0.0
 */
export function zoneClock(ms: number, zone: string): { day: number; minutes: number } {
  const w = wall(ms, zone);
  return { day: Date.UTC(w.y, w.mo - 1, w.d), minutes: w.h * 60 + w.mi };
}

/** UTC offset of a zone at an instant, in minutes (positive east of Greenwich). */
function offsetMinutes(ms: number, zone: string): number {
  const w = wall(ms, zone);
  return Math.round(
    (Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi) - Math.floor(ms / MINUTE) * MINUTE) / MINUTE,
  );
}

/** ISO instant of a wall-clock time (`minutes` into the calendar date `day`) in a zone (DST-safe: resolved twice). */
export function slotToIso(day: number, minutes: number, zone: string): string {
  const wallMs = day + minutes * MINUTE;
  let guess = wallMs - offsetMinutes(wallMs, zone) * MINUTE;
  guess = wallMs - offsetMinutes(guess, zone) * MINUTE;
  return new Date(guess).toISOString();
}

/** A date cell that carries a time of day (so it belongs on the time grid, not in the all-day row). */
const hasTime = (iso: string): boolean => /T\d{2}:\d{2}/.test(iso);

/** A timed event placed on one day of the grid. */
export interface TimedSpan {
  /** Day identity (UTC midnight of the calendar date). */
  readonly day: number;
  /** Start minute of the day. */
  readonly from: number;
  /** End minute of the day (exclusive, at least `from + SNAP_MINUTES`, at most 1440). */
  readonly to: number;
}

/**
 * The slot a date cell occupies on the time grid, or `null` when it is an all-day value (date only) or spans several
 * days (those stay bars in the all-day row). A start without an end lasts {@link DEFAULT_MINUTES}.
 */
export function timedSpanOf(value: CellValue, zone: string): TimedSpan | null {
  const start =
    typeof value === "string"
      ? value
      : value && typeof value === "object" && !Array.isArray(value) && "start" in value
        ? (value as DateValue).start // as-ok: narrowed by `in`
        : null;
  if (!start || !hasTime(start)) return null;
  const t0 = toTime(start);
  if (Number.isNaN(t0)) return null;
  const a = zoneClock(t0, zone);
  const endIso =
    typeof value === "object" && value !== null && !Array.isArray(value) && "end" in value
      ? (value as DateValue).end // as-ok: narrowed by `in`
      : undefined;
  let to = a.minutes + DEFAULT_MINUTES;
  if (endIso) {
    const t1 = toTime(endIso);
    if (!Number.isNaN(t1) && hasTime(endIso)) {
      const b = zoneClock(t1, zone);
      if (b.day !== a.day) {
        // Ending exactly at midnight of the next day still fits this day.
        if (!(b.day === a.day + DAY && b.minutes === 0)) return null;
        to = DAY_MINUTES;
      } else to = b.minutes;
    }
  }
  to = Math.min(DAY_MINUTES, Math.max(a.minutes + SNAP_MINUTES, to));
  return { day: a.day, from: a.minutes, to: Math.max(to, a.minutes + 1) };
}

/** Where one event sits among the events it overlaps: column index and how many columns the cluster has. */
export interface ColumnSlot {
  readonly column: number;
  readonly columns: number;
}

/**
 * Order overlapping events for the grid's cascade: events that overlap (transitively) form a cluster; inside it each
 * event takes the first lane that is free at its start (`column`, how many steps it sits in) and `columns` is how many
 * lanes the cluster needs. Deterministic (start, then longer first, then id).
 *
 * @example
 * packColumns([{ id: "a", from: 60, to: 120 }, { id: "b", from: 90, to: 150 }]) // a: 0/2, b: 1/2
 * @since 1.0.0
 */
export function packColumns(
  events: readonly { readonly id: string; readonly from: number; readonly to: number }[],
): ReadonlyMap<string, ColumnSlot> {
  const sorted = [...events].sort(
    (a, b) => a.from - b.from || b.to - a.to || (a.id < b.id ? -1 : 1),
  );
  const out = new Map<string, ColumnSlot>();
  let cluster: { id: string; column: number }[] = [];
  let ends: number[] = [];
  let clusterEnd = -1;
  const close = (): void => {
    for (const e of cluster) out.set(e.id, { column: e.column, columns: Math.max(1, ends.length) });
    cluster = [];
    ends = [];
  };
  for (const e of sorted) {
    if (cluster.length > 0 && e.from >= clusterEnd) close();
    let column = ends.findIndex((end) => end <= e.from);
    if (column < 0) column = ends.length;
    ends[column] = e.to;
    cluster.push({ id: e.id, column });
    clusterEnd = Math.max(clusterEnd, e.to);
  }
  close();
  return out;
}

const shiftInstant = (iso: string, ms: number): string => {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? iso : new Date(t + ms).toISOString();
};

/**
 * Shift one instant by wall-clock minutes and days in `zone`: the calendar date moves by `days`, the time of day by
 * `minutes`, and the instant is resolved again, so 09:00 stays 09:00 across a DST change (the absolute distance is then
 * 23 or 25 hours, not 24).
 */
function shiftWall(iso: string, minutes: number, days: number, zone: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return iso;
  const clock = zoneClock(t, zone);
  const total = clock.minutes + minutes;
  const dayShift = Math.floor(total / DAY_MINUTES);
  return slotToIso(clock.day + (days + dayShift) * DAY, total - dayShift * DAY_MINUTES, zone);
}

/**
 * Move a timed date cell by minutes and days (start and end together). Drag and Alt+Arrow use it. With a `zone` the
 * move is wall-clock preserving (09:00 stays 09:00 across a DST change); without one it shifts the absolute instant.
 */
export function moveTimed(
  value: CellValue,
  minutes: number,
  days: number,
  zone?: string,
): CellValue {
  const ms = minutes * MINUTE + days * DAY;
  if (ms === 0) return value;
  const shift = (iso: string): string =>
    zone ? shiftWall(iso, minutes, days, zone) : shiftInstant(iso, ms);
  if (typeof value === "string") return hasTime(value) ? shift(value) : value;
  if (value && typeof value === "object" && !Array.isArray(value) && "start" in value) {
    const v = value as DateValue; // as-ok: narrowed by `in`
    return { start: shift(v.start), ...(v.end ? { end: shift(v.end) } : {}) };
  }
  return value;
}

/**
 * The instants a timed date cell covers, expressed on the viewer's wall clock (UTC-midnight day identity plus minutes,
 * the same trick `zoneClock` uses), or `null` for date-only cells. A start without an end lasts
 * {@link DEFAULT_MINUTES}. The hour-zoom timeline positions bars with these.
 */
export function wallSpanOf(value: CellValue, zone: string): { from: number; to: number } | null {
  const start =
    typeof value === "string"
      ? value
      : value && typeof value === "object" && !Array.isArray(value) && "start" in value
        ? (value as DateValue).start // as-ok: narrowed by `in`
        : null;
  if (!start || !hasTime(start)) return null;
  const t0 = toTime(start);
  if (Number.isNaN(t0)) return null;
  const a = zoneClock(t0, zone);
  const from = a.day + a.minutes * MINUTE;
  const endIso =
    typeof value === "object" && value !== null && !Array.isArray(value) && "end" in value
      ? (value as DateValue).end // as-ok: narrowed by `in`
      : undefined;
  const t1 = endIso && hasTime(endIso) ? toTime(endIso) : Number.NaN;
  let to = from + DEFAULT_MINUTES * MINUTE;
  if (!Number.isNaN(t1)) {
    const b = zoneClock(t1, zone);
    to = b.day + b.minutes * MINUTE;
  }
  return { from, to: Math.max(to, from + SNAP_MINUTES * MINUTE) };
}

/** Move only the START of a timed cell (resize from the left), never past {@link SNAP_MINUTES} before the end. */
export function resizeTimedStart(value: CellValue, minutes: number, zone?: string): CellValue {
  const start =
    typeof value === "string"
      ? value
      : value && typeof value === "object" && !Array.isArray(value) && "start" in value
        ? (value as DateValue).start // as-ok: narrowed by `in`
        : null;
  if (!start || !hasTime(start)) return value;
  const t0 = Date.parse(start);
  if (Number.isNaN(t0)) return value;
  const endIso =
    typeof value === "object" && value !== null && !Array.isArray(value) && "end" in value
      ? (value as DateValue).end // as-ok: narrowed by `in`
      : undefined;
  const end = endIso ? Date.parse(endIso) : t0 + DEFAULT_MINUTES * MINUTE;
  const moved = moveTimed(start, minutes, 0, zone);
  const next = typeof moved === "string" ? Date.parse(moved) : t0;
  const clamped = Math.min(next, end - SNAP_MINUTES * MINUTE);
  return { start: new Date(clamped).toISOString(), end: new Date(end).toISOString() };
}

/** Move only the END of a timed cell (resize), never closer than {@link SNAP_MINUTES} to the start; adds an end if absent. */
export function resizeTimed(value: CellValue, minutes: number): CellValue {
  const start =
    typeof value === "string"
      ? value
      : value && typeof value === "object" && !Array.isArray(value) && "start" in value
        ? (value as DateValue).start // as-ok: narrowed by `in`
        : null;
  if (!start || !hasTime(start)) return value;
  const t0 = Date.parse(start);
  if (Number.isNaN(t0)) return value;
  const current =
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    "end" in value &&
    (value as DateValue).end // as-ok: narrowed by `in`
      ? Date.parse((value as DateValue).end as string) // as-ok: truthy above
      : t0 + DEFAULT_MINUTES * MINUTE;
  const end = Math.max(t0 + SNAP_MINUTES * MINUTE, current + minutes * MINUTE);
  return { start, end: new Date(end).toISOString() };
}

/** Round minutes to the snap grid. */
export const snap = (minutes: number): number => Math.round(minutes / SNAP_MINUTES) * SNAP_MINUTES;
