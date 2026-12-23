import type { Field, FieldId, Row } from "../model.ts";
import {
  cellOf,
  cellText,
  dateStart,
  isEmpty,
  isFormulaError,
  optionLabel,
  type ValueContext,
} from "../values.ts";
import { DAY, dayStart, isoDay, startOfWeek } from "./calendar-math.ts";

/** Chart kinds drawn by the SVG renderer. */
export type ChartKind = "bar" | "stacked" | "line" | "area" | "pie" | "donut" | "scatter" | "radar";
/** What the Y axis computes. */
export type ChartAgg = "count" | "sum" | "avg" | "min" | "max";
/** How date X values are grouped. */
export type DateBucket = "day" | "week" | "month" | "year";

/** Chart settings (stored in `view.config`). */
export interface ChartConfig {
  readonly kind: ChartKind;
  readonly x: FieldId;
  readonly y?: FieldId;
  readonly agg: ChartAgg;
  readonly series?: FieldId;
  readonly bucket: DateBucket;
}

/** One category of the X axis. */
export interface Category {
  readonly key: string;
  readonly label: string;
}

/** One series (a color in the legend). */
export interface Series {
  readonly key: string;
  readonly label: string;
  /** One value per category (`null` = no data). */
  readonly values: readonly (number | null)[];
}

/** Everything the renderer needs. */
export interface ChartData {
  readonly categories: readonly Category[];
  readonly series: readonly Series[];
  /** Scatter points (`x`, `y` numeric). */
  readonly points: readonly { readonly x: number; readonly y: number; readonly label: string }[];
  /** Rows that had no usable X value are counted here (shown under the chart). */
  readonly skipped: number;
}

const KINDS: readonly ChartKind[] = [
  "bar",
  "stacked",
  "line",
  "area",
  "pie",
  "donut",
  "scatter",
  "radar",
];

/** Read chart settings from a view's config, with defaults and validation (unknown values fall back, never throw). */
export function chartConfigOf(
  config: Readonly<Record<string, unknown>> | undefined,
  fields: readonly Field[],
): ChartConfig {
  const str = (k: string): string | undefined =>
    typeof config?.[k] === "string" ? (config[k] as string) : undefined; // as-ok: checked
  const has = (id: string | undefined): id is string =>
    id !== undefined && fields.some((f) => f.id === id);
  const kind = KINDS.find((k) => k === str("kind")) ?? "bar";
  const agg =
    (["count", "sum", "avg", "min", "max"] as const).find((a) => a === str("agg")) ?? "count";
  const bucket =
    (["day", "week", "month", "year"] as const).find((b) => b === str("bucket")) ?? "month";
  const x = str("x");
  const y = str("y");
  const series = str("series");
  const fallback = fields.find((f) => f.type === "select") ?? fields[0];
  return {
    kind,
    agg,
    bucket,
    x: has(x) ? x : (fallback?.id ?? ""),
    ...(has(y) ? { y } : {}),
    ...(has(series) ? { series } : {}),
  };
}

/** Bucket key + label of a date. */
function dateBucket(ms: number, bucket: DateBucket, locale: string): Category {
  const d = new Date(ms);
  if (bucket === "year")
    return { key: String(d.getUTCFullYear()), label: String(d.getUTCFullYear()) };
  if (bucket === "month")
    return {
      key: isoDay(ms).slice(0, 7),
      label: new Intl.DateTimeFormat(locale, {
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      }).format(ms),
    };
  if (bucket === "week") {
    const w = startOfWeek(ms, 1);
    return {
      key: isoDay(w),
      label: new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(w),
    };
  }
  const t = dayStart(ms);
  return {
    key: isoDay(t),
    label: new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(t),
  };
}

/** Categories (key + label) a row belongs to for a field; `[]` when it has no usable value. */
export function categoriesOf(
  row: Row,
  field: Field,
  bucket: DateBucket,
  ctx: ValueContext,
): readonly Category[] {
  const v = cellOf(row, field, ctx);
  if (isEmpty(v) && field.type !== "checkbox") return [];
  if (isFormulaError(v)) return [];
  switch (field.type) {
    case "select":
      return [{ key: String(v), label: optionLabel(field, String(v)) }];
    case "multiSelect":
      return (Array.isArray(v) ? v : []).map((id) => ({
        key: String(id),
        label: optionLabel(field, String(id)),
      }));
    case "checkbox":
      return [{ key: v === true ? "true" : "false", label: v === true ? "✓" : "—" }];
    case "date":
    case "createdAt":
    case "updatedAt": {
      const ms = dateStart(v);
      return Number.isNaN(ms) ? [] : [dateBucket(ms, bucket, ctx.locale)];
    }
    default: {
      const text = cellText(field, v, ctx);
      return text === "" ? [] : [{ key: text, label: text }];
    }
  }
}

function aggregateValues(agg: ChartAgg, values: readonly number[], count: number): number | null {
  if (agg === "count") return count;
  if (values.length === 0) return null;
  if (agg === "sum") return values.reduce((a, b) => a + b, 0);
  if (agg === "avg") return values.reduce((a, b) => a + b, 0) / values.length;
  return agg === "min" ? Math.min(...values) : Math.max(...values);
}

/**
 * Group rows into categories (X) and series, aggregating Y per cell. Select fields list all their options (empty
 * ones too, in option order); dates are bucketed and sorted; other values appear sorted by label with a numeric-aware
 * collator. Rows without a usable X value are counted in `skipped`, never drawn as a phantom "empty" bar.
 *
 * @example
 * buildChart(rows, fields, { kind: "bar", x: "status", agg: "count", bucket: "month" }, ctx)
 * @since 1.0.0
 */
export function buildChart(
  rows: readonly Row[],
  fields: readonly Field[],
  config: ChartConfig,
  ctx: ValueContext,
): ChartData {
  const xField = fields.find((f) => f.id === config.x);
  const yField = config.y ? fields.find((f) => f.id === config.y) : undefined;
  const sField = config.series ? fields.find((f) => f.id === config.series) : undefined;
  if (!xField) return { categories: [], series: [], points: [], skipped: rows.length };
  const num = (row: Row, f: Field | undefined): number | null => {
    if (!f) return null;
    const v = cellOf(row, f, ctx);
    if (typeof v === "number" && Number.isFinite(v)) return v;
    if ((f.type === "date" || f.type === "createdAt" || f.type === "updatedAt") && !isEmpty(v)) {
      const ms = dateStart(v);
      return Number.isNaN(ms) ? null : ms / DAY;
    }
    return null;
  };
  if (config.kind === "scatter") {
    const points = rows.flatMap((r) => {
      const x = num(r, xField);
      const y = yField ? num(r, yField) : null;
      return x === null || y === null
        ? []
        : [{ x, y, label: cellText(xField, cellOf(r, xField, ctx), ctx) }];
    });
    return { categories: [], series: [], points, skipped: rows.length - points.length };
  }
  const cats = new Map<string, Category>();
  if (xField.type === "select" || xField.type === "multiSelect")
    for (const o of xField.options) cats.set(o.id, { key: o.id, label: o.label });
  const seriesMeta = new Map<string, Category>();
  const cells = new Map<string, { count: number; values: number[] }>();
  let skipped = 0;
  for (const row of rows) {
    const xs = categoriesOf(row, xField, config.bucket, ctx);
    if (xs.length === 0) {
      skipped++;
      continue;
    }
    const ss = sField ? categoriesOf(row, sField, config.bucket, ctx) : [{ key: "", label: "" }];
    const y = yField && config.agg !== "count" ? num(row, yField) : null;
    for (const x of xs) {
      if (!cats.has(x.key)) cats.set(x.key, x);
      for (const s of ss.length > 0 ? ss : [{ key: "\u0000", label: "—" }]) {
        if (!seriesMeta.has(s.key)) seriesMeta.set(s.key, s);
        const k = `${x.key}\u0001${s.key}`;
        const cell = cells.get(k) ?? { count: 0, values: [] };
        cell.count++;
        if (y !== null) cell.values.push(y);
        cells.set(k, cell);
      }
    }
  }
  const collator = new Intl.Collator(ctx.locale, { numeric: true });
  const isDate =
    xField.type === "date" || xField.type === "createdAt" || xField.type === "updatedAt";
  const optionOrder =
    xField.type === "select" || xField.type === "multiSelect"
      ? xField.options.map((o) => o.id)
      : null;
  const rank = (k: string): number => {
    const i = optionOrder?.indexOf(k) ?? -1;
    return i < 0 ? Number.POSITIVE_INFINITY : i;
  };
  const categories = [...cats.values()].sort((a, b) => {
    if (optionOrder) {
      const [ra, rb] = [rank(a.key), rank(b.key)];
      if (ra !== rb) return ra < rb ? -1 : 1;
    }
    return isDate
      ? a.key < b.key
        ? -1
        : a.key > b.key
          ? 1
          : 0
      : collator.compare(a.label, b.label);
  });
  const seriesList = [...seriesMeta.values()].sort((a, b) => collator.compare(a.label, b.label));
  const label = yField && config.agg !== "count" ? `${config.agg}(${yField.name})` : "count";
  const series: Series[] = seriesList.map((s) => ({
    key: s.key,
    label: sField ? s.label : label,
    values: categories.map((c) => {
      const cell = cells.get(`${c.key}\u0001${s.key}`);
      return cell
        ? aggregateValues(config.agg, cell.values, cell.count)
        : config.agg === "count"
          ? 0
          : null;
    }),
  }));
  return { categories, series, points: [], skipped };
}

/** A "nice" axis for a data range: round step, ticks including 0 for non-negative data. */
export function niceScale(
  min: number,
  max: number,
  target = 5,
): { min: number; max: number; ticks: readonly number[] } {
  let lo = Math.min(min, 0);
  let hi = Math.max(max, 0);
  if (lo === hi) hi = lo + 1;
  const raw = (hi - lo) / Math.max(1, target);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 2.5, 5, 10].find((m) => m * mag >= raw) ?? 10) * mag;
  lo = Math.floor(lo / step) * step;
  hi = Math.ceil(hi / step) * step;
  const ticks: number[] = [];
  for (let t = lo; t <= hi + step / 2; t += step) ticks.push(Math.round(t / step) * step);
  return { min: lo, max: hi, ticks };
}

/** SVG path of a polyline through points (`M x y L …`). */
export const linePath = (pts: readonly { x: number; y: number }[]): string =>
  pts.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(" ");

/** SVG path of the area under a polyline down to `baseline`. */
export function areaPath(pts: readonly { x: number; y: number }[], baseline: number): string {
  const first = pts[0];
  const last = pts[pts.length - 1];
  return first && last
    ? `${linePath(pts)} L${last.x.toFixed(2)} ${baseline.toFixed(2)} L${first.x.toFixed(2)} ${baseline.toFixed(2)} Z`
    : "";
}

/** SVG path of a pie / donut slice (angles in radians, 0 at 12 o'clock, clockwise). */
export function arcPath(
  cx: number,
  cy: number,
  r: number,
  inner: number,
  a0: number,
  a1: number,
): string {
  const full = a1 - a0 >= Math.PI * 2 - 1e-6;
  const end = full ? a0 + Math.PI * 2 - 1e-4 : a1;
  const p = (rad: number, radius: number): string =>
    `${(cx + radius * Math.sin(rad)).toFixed(2)} ${(cy - radius * Math.cos(rad)).toFixed(2)}`;
  const large = end - a0 > Math.PI ? 1 : 0;
  const outer = `M${p(a0, r)} A${r} ${r} 0 ${large} 1 ${p(end, r)}`;
  return inner > 0
    ? `${outer} L${p(end, inner)} A${inner} ${inner} 0 ${large} 0 ${p(a0, inner)} Z`
    : `${outer} L${cx} ${cy} Z`;
}

/** Radar polygon points for values on `n` axes (scaled to `max`). */
export function radarPoints(
  values: readonly (number | null)[],
  cx: number,
  cy: number,
  r: number,
  max: number,
): readonly { x: number; y: number }[] {
  const n = values.length;
  return values.map((v, i) => {
    const a = (Math.PI * 2 * i) / Math.max(1, n);
    const rr = max > 0 ? (Math.max(0, v ?? 0) / max) * r : 0;
    return { x: cx + rr * Math.sin(a), y: cy - rr * Math.cos(a) };
  });
}
