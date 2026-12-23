import { aggregate } from "./aggregate.ts";
import type { CellValue, DatabaseSchema, Field, Row } from "./model.ts";
import { type Computed, cellText, type FormulaErrorValue, type ValueContext } from "./values.ts";

/** Read access to other databases (the memory adapter holds them all; a host adapter answers from its cache). */
export interface RelationResolver {
  schema(databaseId: string): DatabaseSchema | null;
  row(databaseId: string, rowId: string): Row | undefined;
  /** Computed values (formulas, rollups) of the target database, for rollups over computed fields. */
  computed(databaseId: string): Computed;
}

type CellOut = CellValue | FormulaErrorValue;
const err = (code: string, message: string): FormulaErrorValue => ({ error: code, message });

/** The title of a row: its first non-empty text-like cell (a database has no dedicated title field), else the id. */
export function rowTitle(schema: DatabaseSchema, row: Row, ctx: ValueContext): string {
  for (const f of schema.fields) {
    if (f.type !== "text" && f.type !== "url" && f.type !== "email") continue;
    const text = cellText(f, row.values[f.id] ?? null, ctx).trim();
    if (text !== "") return text;
  }
  return row.id;
}

/** Row ids stored in a relation cell. */
export function linkedIds(row: Row, field: Field): readonly string[] {
  const v = row.values[field.id];
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

/**
 * Compute every rollup field of `rows`: the aggregate of `field` over the rows linked through `relation`. A broken
 * definition (deleted relation or target field) is a `#REF` VALUE in the cell, never an exception.
 *
 * @example
 * const rollups = computeRollups(rows, fields, { locale: "en", now: Date.now() }, resolver);
 * @since 1.0.0
 */
export function computeRollups(
  rows: readonly Row[],
  fields: readonly Field[],
  ctx: ValueContext,
  resolver: RelationResolver,
): Computed {
  const rollups = fields.filter(
    (f): f is Extract<Field, { type: "rollup" }> => f.type === "rollup",
  );
  const out = new Map<string, Record<string, CellOut>>();
  if (rollups.length === 0) return out;
  for (const row of rows) {
    const mine: Record<string, CellOut> = {};
    out.set(row.id, mine);
    for (const f of rollups) {
      const relation = fields.find((x) => x.id === f.relation);
      if (relation?.type !== "relation") {
        mine[f.id] = err("#REF", "The relation field no longer exists.");
        continue;
      }
      const target = resolver.schema(relation.target);
      const targetField = target?.fields.find((x) => x.id === f.field);
      if (!target || !targetField) {
        mine[f.id] = err("#REF", "The rolled-up field no longer exists.");
        continue;
      }
      const linked = linkedIds(row, relation)
        .map((id) => resolver.row(relation.target, id))
        .filter((r): r is Row => r !== undefined);
      mine[f.id] = aggregate(f.fn, targetField, linked, {
        ...ctx,
        computed: resolver.computed(relation.target),
      });
    }
  }
  return out;
}

/** Merge computed maps (later maps win per field). */
export function mergeComputed(...maps: readonly Computed[]): Computed {
  const out = new Map<string, Record<string, CellOut>>();
  for (const m of maps)
    for (const [rowId, values] of m) out.set(rowId, { ...(out.get(rowId) ?? {}), ...values });
  return out;
}

/** Does `fields` contain anything whose value depends on another database? */
export const hasRelations = (fields: readonly Field[]): boolean =>
  fields.some((f) => f.type === "relation" || f.type === "rollup");
