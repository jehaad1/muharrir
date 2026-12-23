import { matchesFilter } from "./filter.ts";
import type {
  CellValue,
  Field,
  GroupInfo,
  GroupSpec,
  Row,
  RowPage,
  RowQuery,
  SortSpec,
} from "./model.ts";
import {
  cellOf,
  cellText,
  compareCells,
  type FormulaErrorValue,
  foldText,
  isEmpty,
  isFormulaError,
  type ValueContext,
} from "./values.ts";

/** Rows of one group (a multi-select row appears in every group it belongs to). */
export interface RowGroup {
  /** Option id / value, or `null` for "no value". */
  readonly key: string | null;
  readonly rows: readonly Row[];
}

const fieldMap = (fields: readonly Field[]): ReadonlyMap<string, Field> =>
  new Map(fields.map((f) => [f.id, f]));

/** Group keys a cell belongs to (`[null]` when empty). */
export function groupKeysOf(
  field: Field,
  value: CellValue | FormulaErrorValue,
  ctx: ValueContext,
): readonly (string | null)[] {
  if (isEmpty(value)) return [null];
  if (isFormulaError(value)) return ["#ERR"];
  if (field.type === "multiSelect" && Array.isArray(value)) return value.map(String);
  if (field.type === "relation" && Array.isArray(value)) return value.map(String);
  if (field.type === "select") return [String(value)];
  if (field.type === "checkbox") return [value === true ? "true" : "false"];
  if (field.type === "date" || field.type === "createdAt" || field.type === "updatedAt")
    return [cellText(field, value, { ...ctx }).slice(0, 64)];
  return [cellText(field, value, ctx)];
}

/**
 * Split rows into groups for a board / grouped table. Option fields list every option (empty ones too, unless
 * `hideEmpty`) in the option order, then explicit `spec.order` first; the "no value" group is listed only when it has rows.
 *
 * @example
 * groupRows(rows, fields, { field: "status" }, ctx) // [{ key: "todo", rows: [...] }, …]
 * @since 1.0.0
 */
export function groupRows(
  rows: readonly Row[],
  fields: readonly Field[],
  spec: GroupSpec,
  ctx: ValueContext,
): readonly RowGroup[] {
  const field = fieldMap(fields).get(spec.field);
  if (!field) return [{ key: null, rows }];
  const buckets = new Map<string | null, Row[]>();
  const order: (string | null)[] = [];
  const touch = (key: string | null): Row[] => {
    let list = buckets.get(key);
    if (!list) {
      list = [];
      buckets.set(key, list);
      order.push(key);
    }
    return list;
  };
  if (field.type === "select" || field.type === "multiSelect")
    for (const o of field.options) touch(o.id);
  for (const row of rows)
    for (const key of groupKeysOf(field, cellOf(row, field, ctx), ctx)) touch(key).push(row);
  const explicit = spec.order ?? [];
  const rank = (k: string | null): number => {
    if (k === null) return Number.POSITIVE_INFINITY;
    const at = explicit.indexOf(k);
    return at < 0 ? explicit.length + order.indexOf(k) : at;
  };
  const sorted = [...order].sort((a, b) => rank(a) - rank(b));
  return sorted
    .filter((k) =>
      k === null
        ? (buckets.get(k)?.length ?? 0) > 0
        : !spec.hideEmpty || (buckets.get(k)?.length ?? 0) > 0,
    )
    .map((key) => ({ key, rows: buckets.get(key) ?? [] }));
}

/** Stable multi-key sort; empties always last (both directions); ties keep the manual `order`. */
export function sortRows(
  rows: readonly Row[],
  fields: readonly Field[],
  sort: readonly SortSpec[],
  ctx: ValueContext,
): readonly Row[] {
  const map = fieldMap(fields);
  const collator = new Intl.Collator(ctx.locale, { numeric: true, sensitivity: "base" });
  const keys = sort.flatMap((s) => {
    const field = map.get(s.field);
    return field ? [{ field, dir: s.dir === "desc" ? -1 : 1 }] : [];
  });
  return [...rows].sort((a, b) => {
    for (const { field, dir } of keys) {
      const va = cellOf(a, field, ctx);
      const vb = cellOf(b, field, ctx);
      const c = compareCells(field, va, vb, collator);
      if (c === null) {
        const ea = isEmpty(va);
        const eb = isEmpty(vb);
        if (ea !== eb) return ea ? 1 : -1; // empties last whatever the direction
        continue;
      }
      if (c !== 0) return c * dir;
    }
    return a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  });
}

/** Filter + search (no sorting or paging) — also what charts and summaries run over. */
export function filterRows(
  rows: readonly Row[],
  fields: readonly Field[],
  query: Pick<RowQuery, "filter" | "search">,
  ctx: ValueContext,
): readonly Row[] {
  const map = fieldMap(fields);
  const needle = query.search?.trim() ? foldText(query.search.trim(), ctx.locale) : "";
  return rows.filter((row) => {
    if (!matchesFilter(row, query.filter, map, ctx)) return false;
    if (!needle) return true;
    return fields.some((f) =>
      foldText(cellText(f, cellOf(row, f, ctx), ctx), ctx.locale).includes(needle),
    );
  });
}

/**
 * The whole query pipeline over in-memory rows (what `memoryDatabaseAdapter` and "fetch everything" adapters use):
 * filter → search → sort → group order → page. Pure and deterministic (`ctx.now` is injected).
 *
 * @example
 * const page = evaluateQuery(rows, fields, { limit: 50, sort: [{ field: "due", dir: "asc" }] }, ctx);
 * @since 1.0.0
 */
export function evaluateQuery(
  rows: readonly Row[],
  fields: readonly Field[],
  query: RowQuery,
  ctx: ValueContext,
): RowPage {
  const filtered = filterRows(rows, fields, query, ctx);
  let ordered = sortRows(filtered, fields, query.sort ?? [], ctx);
  let groups: readonly GroupInfo[] | undefined;
  if (query.group) {
    const grouped = groupRows(ordered, fields, query.group, ctx);
    groups = grouped.map((g) => ({ key: g.key, count: g.rows.length }));
    const seen = new Set<string>();
    ordered = grouped
      .flatMap((g) => g.rows)
      .filter((r) => {
        if (seen.has(r.id)) return false;
        seen.add(r.id);
        return true;
      });
  }
  const start = query.cursor ? Math.max(0, Number.parseInt(query.cursor, 10) || 0) : 0;
  const end = start + Math.max(1, query.limit);
  const pageRows = ordered.slice(start, end);
  const computed = rollupValues(pageRows, fields, ctx);
  return {
    rows: pageRows,
    nextCursor: end < ordered.length ? String(end) : null,
    totalCount: ordered.length,
    ...(groups ? { groups } : {}),
    ...(computed ? { computed } : {}),
  };
}

/** Rollup values of the rows on a page (`undefined` when the database has no rollups): what `RowPage.computed` carries. */
function rollupValues(
  rows: readonly Row[],
  fields: readonly Field[],
  ctx: ValueContext,
): NonNullable<RowPage["computed"]> | undefined {
  const rollups = fields.filter((f) => f.type === "rollup");
  if (rollups.length === 0 || !ctx.computed) return undefined;
  const out: Record<string, Record<string, CellValue | FormulaErrorValue>> = {};
  for (const row of rows) {
    const mine: Record<string, CellValue | FormulaErrorValue> = {};
    for (const f of rollups) {
      const v = ctx.computed.get(row.id)?.[f.id];
      if (v !== undefined) mine[f.id] = v;
    }
    out[row.id] = mine;
  }
  return out;
}
