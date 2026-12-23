import type { CellValue, DatabaseSchema, Field, FieldId, Row, RowId } from "./model.ts";
import { linkedIds } from "./relations.ts";

/** A relation field definition. */
export type RelationField = Extract<Field, { type: "relation" }>;

/** Read access to the databases an adapter holds (schema + rows by database id). */
export interface LinkStore {
  schema(databaseId: string): DatabaseSchema | undefined;
  rows(databaseId: string): readonly Row[] | undefined;
}

/** One cell to rewrite: the whole relation cell of `rowId` becomes `value` (`null` clears it). */
export interface CellEdit {
  readonly databaseId: string;
  readonly rowId: RowId;
  readonly fieldId: FieldId;
  readonly value: readonly string[] | null;
}

/** The partner of a two-way relation, or `undefined` when the pairing is missing or inconsistent. */
export function partnerOf(
  store: LinkStore,
  databaseId: string,
  field: RelationField,
): RelationField | undefined {
  if (!field.reverse) return undefined;
  const partner = store.schema(field.target)?.fields.find((f) => f.id === field.reverse);
  return partner?.type === "relation" && partner.target === databaseId ? partner : undefined;
}

const cellOf = (rows: readonly Row[] | undefined, rowId: RowId, field: Field): readonly string[] =>
  linkedIds(
    rows?.find((r) => r.id === rowId) ?? {
      id: rowId,
      order: 0,
      values: {},
      createdAt: 0,
      updatedAt: 0,
    },
    field,
  );

const keep = (list: readonly string[]): readonly string[] | null => (list.length > 0 ? list : null);

/**
 * The edits that keep a two-way relation consistent when one row's relation cell changes from `before` to `after`:
 * the removed targets lose the back-link, the added ones gain it; when the partner holds at most one link, a target
 * that already pointed elsewhere takes the new link and the row it used to point at loses its forward link.
 *
 * @example
 * reverseEdits(store, { databaseId: "tasks", rowId: "t1" }, field, [], ["p1"])
 * // → [{ databaseId: "projects", rowId: "p1", fieldId: "tasks", value: ["t1"] }]
 * @since 1.0.0
 */
export function reverseEdits(
  store: LinkStore,
  source: { readonly databaseId: string; readonly rowId: RowId },
  field: RelationField,
  before: readonly string[],
  after: readonly string[],
): CellEdit[] {
  const partner = partnerOf(store, source.databaseId, field);
  if (!partner) return [];
  const targetRows = store.rows(field.target);
  const sourceRows = store.rows(source.databaseId);
  const had = new Set(before);
  const has = new Set(after);
  const edits: CellEdit[] = [];
  for (const t of before) {
    if (has.has(t) || !targetRows?.some((r) => r.id === t)) continue;
    const next = cellOf(targetRows, t, partner).filter((x) => x !== source.rowId);
    edits.push({ databaseId: field.target, rowId: t, fieldId: partner.id, value: keep(next) });
  }
  for (const t of after) {
    if (had.has(t) || !targetRows?.some((r) => r.id === t)) continue;
    const current = cellOf(targetRows, t, partner);
    if (partner.multiple === false) {
      for (const displaced of current) {
        if (displaced === source.rowId) continue;
        const forward = cellOf(sourceRows, displaced, field).filter((x) => x !== t);
        edits.push({
          databaseId: source.databaseId,
          rowId: displaced,
          fieldId: field.id,
          value: keep(forward),
        });
      }
      edits.push({
        databaseId: field.target,
        rowId: t,
        fieldId: partner.id,
        value: [source.rowId],
      });
    } else {
      const next = current.includes(source.rowId) ? current : [...current, source.rowId];
      edits.push({ databaseId: field.target, rowId: t, fieldId: partner.id, value: next });
    }
  }
  return edits;
}

/** The partner field to create for a two-way relation that has none yet (it points back at `databaseId`). */
export function newPartnerField(
  field: RelationField,
  databaseId: string,
  databaseName: string,
): RelationField | null {
  if (!field.reverse) return null;
  return {
    id: field.reverse,
    name: field.reverseName?.trim() || databaseName,
    type: "relation",
    target: databaseId,
    multiple: true,
    reverse: field.id,
  };
}

/**
 * The back-links of every existing row once a pairing exists: one edit per target row, built from the forward cells
 * of all source rows (used when a two-way relation is created on a database that already has links).
 */
export function backfillEdits(
  store: LinkStore,
  databaseId: string,
  field: RelationField,
): CellEdit[] {
  const partner = field.reverse;
  if (!partner) return [];
  const incoming = new Map<RowId, string[]>();
  for (const row of store.rows(databaseId) ?? [])
    for (const t of linkedIds(row, field)) incoming.set(t, [...(incoming.get(t) ?? []), row.id]);
  const out: CellEdit[] = [];
  for (const [t, ids] of incoming)
    if (store.rows(field.target)?.some((r) => r.id === t))
      out.push({ databaseId: field.target, rowId: t, fieldId: partner, value: ids });
  return out;
}

/** Apply cell edits to a row's values (returns the new values). */
export function withCell(
  values: Readonly<Record<string, CellValue>>,
  edit: CellEdit,
): Record<string, CellValue> {
  const next: Record<string, CellValue> = { ...values };
  if (edit.value === null) delete next[edit.fieldId];
  else next[edit.fieldId] = [...edit.value];
  return next;
}
