import { createStore, MuharrirError, type WritableStore } from "@muharrir/core";
import type {
  DatabaseAction,
  DatabaseAdapter,
  DatabaseTemplate,
  RowPosition,
  SchemaState,
} from "./adapter.ts";
import { computeFormulas } from "./formula/index.ts";
import type {
  CellValue,
  DatabaseSchema,
  Field,
  Row,
  RowId,
  RowPage,
  RowQuery,
  View,
} from "./model.ts";
import { orderBetween } from "./order.ts";
import { evaluateQuery } from "./query.ts";
import {
  computeRollups,
  hasRelations,
  linkedIds,
  mergeComputed,
  type RelationResolver,
  rowTitle,
} from "./relations.ts";
import {
  backfillEdits,
  type CellEdit,
  newPartnerField,
  partnerOf,
  type RelationField,
  reverseEdits,
  withCell,
} from "./reverse-links.ts";
import { applySchemaOps } from "./schema-ops.ts";
import { templateData } from "./templates.ts";
import type { Computed } from "./values.ts";

/** Options of {@link memoryDatabaseAdapter}. */
export interface MemoryDatabaseOptions {
  /** Databases to start with (`id → schema + rows`). */
  readonly databases?: Readonly<
    Record<string, { readonly schema: DatabaseSchema; readonly rows: readonly Row[] }>
  >;
  /** Epoch ms; inject for deterministic tests (default `Date.now`). */
  readonly clock?: () => number;
  /** Id generator (default `crypto.randomUUID`). */
  readonly ids?: () => string;
  readonly locale?: string;
  /** Recorded as `createdBy`/`updatedBy`. */
  readonly user?: string;
  /** Permission check (default: everything allowed). */
  readonly can?: (action: DatabaseAction, databaseId?: string) => boolean;
}

interface Db {
  schema: DatabaseSchema;
  rows: Row[];
  version: number;
  computed?: { version: number; value: Computed };
}

interface Live {
  readonly databaseId: string;
  readonly query: RowQuery;
  readonly store: WritableStore<RowPage | "loading">;
}

/** Cap of live query stores kept per adapter (oldest dropped; their holders keep a valid last snapshot). */
const MAX_LIVE = 64;

/**
 * An in-memory {@link DatabaseAdapter} for demos and tests. Queries run through the same pure `evaluateQuery` an
 * "everything is fetched" host adapter would use; formulas are computed once per data version and shared by queries.
 * Stores update synchronously after each mutation.
 *
 * @example
 * const adapter = memoryDatabaseAdapter();
 * const id = await adapter.createDatabase?.({ name: "Tasks", template: "tasks" });
 * @since 1.0.0
 */
export function memoryDatabaseAdapter(options: MemoryDatabaseOptions = {}): DatabaseAdapter & {
  readonly snapshot: (
    databaseId: string,
  ) => { readonly schema: DatabaseSchema; readonly rows: readonly Row[] } | null;
} {
  const clock = options.clock ?? Date.now;
  const locale = options.locale ?? "en";
  const newId = options.ids ?? ((): string => crypto.randomUUID());
  const dbs = new Map<string, Db>();
  const schemaStores = new Map<string, WritableStore<SchemaState>>();
  const live = new Map<string, Live>();
  for (const [id, d] of Object.entries(options.databases ?? {}))
    dbs.set(id, {
      schema: d.schema,
      rows: [...d.rows].sort((a, b) => a.order - b.order),
      version: 1,
    });

  const must = (id: string): Db => {
    const db = dbs.get(id);
    if (!db) throw new MuharrirError("E_NOT_FOUND", `Database "${id}" does not exist.`);
    return db;
  };
  const allowed = (a: DatabaseAction, id?: string): boolean => options.can?.(a, id) ?? true;
  const require = (a: DatabaseAction, id?: string): void => {
    if (!allowed(a, id)) throw new MuharrirError("E_POLICY", `Not allowed: ${a}.`);
  };
  const dbOfRow = (rowId: RowId): Db | undefined =>
    [...dbs.values()].find((d) => d.rows.some((r) => r.id === rowId));

  // Rollups read OTHER databases, so computed values are cached per global data generation, not per database.
  let generation = 1;
  const visiting = new Set<Db>();
  const indexes = new Map<Db, { generation: number; byId: Map<RowId, Row> }>();
  const rowIndex = (db: Db): Map<RowId, Row> => {
    const hit = indexes.get(db);
    if (hit?.generation === generation) return hit.byId;
    const byId = new Map(db.rows.map((r) => [r.id, r]));
    indexes.set(db, { generation, byId });
    return byId;
  };
  const resolver: RelationResolver = {
    schema: (id) => dbs.get(id)?.schema ?? null,
    row: (id, rowId) => {
      const db = dbs.get(id);
      return db ? rowIndex(db).get(rowId) : undefined;
    },
    // A rollup that (transitively) reads its own database would recurse forever: the inner read sees no computed values.
    computed: (id) => {
      const db = dbs.get(id);
      return db && !visiting.has(db) ? computedOf(db) : new Map();
    },
  };
  const titleOf = (id: string, rowId: string): string | null => {
    const db = dbs.get(id);
    const row = db ? rowIndex(db).get(rowId) : undefined;
    return db && row ? rowTitle(db.schema, row, { locale, now: clock() }) : null;
  };
  const computedOf = (db: Db): Computed => {
    if (db.computed?.version === generation) return db.computed.value;
    visiting.add(db);
    try {
      const rollups = hasRelations(db.schema.fields)
        ? computeRollups(db.rows, db.schema.fields, { locale, now: clock() }, resolver)
        : new Map();
      const formulas = computeFormulas(db.rows, db.schema.fields, {
        locale,
        now: clock(),
        base: rollups,
      });
      const value = mergeComputed(rollups, formulas);
      db.computed = { version: generation, value };
      return value;
    } finally {
      visiting.delete(db);
    }
  };
  const page = (db: Db, query: RowQuery): RowPage =>
    evaluateQuery(db.rows, db.schema.fields, query, {
      locale,
      now: clock(),
      computed: computedOf(db),
      titleOf,
    });
  const changed = (id: string, db: Db): void => {
    db.version++;
    generation++;
    schemaStores.get(id)?.set(db.schema);
    for (const l of live.values()) {
      const target = dbs.get(l.databaseId);
      // Queries of other databases refresh too when they link here (their rollups/titles may have changed).
      if (target && (l.databaseId === id || hasRelations(target.schema.fields)))
        l.store.set(page(target, l.query));
    }
  };
  /** Remove links to deleted rows from every relation cell (no dangling ids in stored data). */
  const pruneLinks = (targetId: string, gone: ReadonlySet<RowId>): void => {
    for (const [id, other] of dbs) {
      const relations = other.schema.fields.filter(
        (f) => f.type === "relation" && f.target === targetId,
      );
      if (relations.length === 0) continue;
      let touched = false;
      other.rows = other.rows.map((r) => {
        let values: Record<string, CellValue> | null = null;
        for (const f of relations) {
          const v = r.values[f.id];
          if (!Array.isArray(v) || !v.some((x) => gone.has(String(x)))) continue;
          values ??= { ...r.values };
          const kept = v.filter((x) => !gone.has(String(x)));
          if (kept.length > 0) values[f.id] = kept;
          else delete values[f.id];
        }
        if (!values) return r;
        touched = true;
        return stamp({ ...r, values });
      });
      if (touched) changed(id, other);
    }
  };
  const stamp = (row: Row): Row => ({
    ...row,
    updatedAt: clock(),
    ...(options.user ? { updatedBy: options.user } : {}),
  });
  const linkStore = {
    schema: (id: string) => dbs.get(id)?.schema,
    rows: (id: string) => dbs.get(id)?.rows,
  };
  /** Write relation cells (the partner side of two-way relations) and refresh every touched database. */
  const applyEdits = (edits: readonly CellEdit[]): void => {
    const touched = new Set<string>();
    for (const e of edits) {
      const db = dbs.get(e.databaseId);
      if (!db) continue;
      db.rows = db.rows.map((r) =>
        r.id === e.rowId ? stamp({ ...r, values: withCell(r.values, e) }) : r,
      );
      touched.add(e.databaseId);
    }
    for (const id of touched) changed(id, must(id));
  };
  /** A row's relation cells changed (`before` = `undefined` for a new row): keep the partners of two-way relations in step. */
  const syncRowLinks = (databaseId: string, before: Row | undefined, after: Row): void => {
    const db = dbs.get(databaseId);
    const edits: CellEdit[] = [];
    for (const f of db?.schema.fields ?? []) {
      if (f.type !== "relation" || !f.reverse) continue;
      const was = before ? linkedIds(before, f) : [];
      const now = linkedIds(after, f);
      if (was.join("\u0000") === now.join("\u0000")) continue;
      edits.push(
        ...reverseEdits(linkStore, { databaseId, rowId: after.id }, f as RelationField, was, now),
      );
    }
    if (edits.length > 0) applyEdits(edits);
  };
  /** Create missing partners of new two-way relations (backfilled from existing links) and unpair removed ones. */
  const syncPairs = (id: string, previous: DatabaseSchema): void => {
    const db = must(id);
    for (const f of db.schema.fields) {
      if (f.type !== "relation" || !f.reverse || partnerOf(linkStore, id, f)) continue;
      const target = dbs.get(f.target);
      if (!target || target.schema.fields.some((x) => x.id === f.reverse)) continue;
      const partner = newPartnerField(f, id, db.schema.name);
      if (!partner) continue;
      target.schema = {
        ...target.schema,
        fields: [...target.schema.fields, partner],
        views: target.schema.views.map((v) =>
          v.type === "table" || v.type === "list"
            ? { ...v, visibleFields: [...v.visibleFields, partner.id] }
            : v,
        ),
      };
      changed(f.target, target);
      applyEdits(backfillEdits(linkStore, id, f));
    }
    for (const old of previous.fields) {
      if (old.type !== "relation" || !old.reverse) continue;
      const now = db.schema.fields.find((x) => x.id === old.id);
      if (now?.type === "relation" && now.reverse === old.reverse && now.target === old.target)
        continue;
      const target = dbs.get(old.target);
      const partner = target?.schema.fields.find((x) => x.id === old.reverse);
      if (!target || partner?.type !== "relation" || partner.reverse !== old.id) continue;
      const { reverse: _gone, reverseName: _name, ...kept } = partner;
      target.schema = {
        ...target.schema,
        fields: target.schema.fields.map((x) => (x.id === partner.id ? (kept as Field) : x)),
      };
      changed(old.target, target);
    }
  };
  const orderFor = (db: Db, at: RowPosition | undefined, skip?: RowId): number => {
    const list = db.rows.filter((r) => r.id !== skip);
    if (at?.before !== undefined) {
      const i = list.findIndex((r) => r.id === at.before);
      if (i >= 0) return orderBetween(list[i - 1]?.order, list[i]?.order);
    }
    if (at?.after !== undefined) {
      const i = list.findIndex((r) => r.id === at.after);
      if (i >= 0) return orderBetween(list[i]?.order, list[i + 1]?.order);
    }
    return orderBetween(list[list.length - 1]?.order, undefined);
  };
  const sorted = (db: Db): void => {
    db.rows.sort((a, b) => a.order - b.order);
  };
  const create = (name: string, template: DatabaseTemplate | undefined): string => {
    const id = newId();
    const data = templateData(template ?? "blank", { now: clock(), locale, ids: newId });
    const now = clock();
    dbs.set(id, {
      schema: { ...data.schema, name },
      rows: data.rows.map((r) => ({ ...r, createdAt: now, updatedAt: now })),
      version: 1,
    });
    return id;
  };

  return {
    snapshot: (id) => {
      const db = dbs.get(id);
      return db ? { schema: db.schema, rows: db.rows } : null;
    },
    schema(id) {
      let store = schemaStores.get(id);
      if (!store) {
        const db = dbs.get(id);
        store = createStore<SchemaState>(db ? db.schema : "notFound");
        schemaStores.set(id, store);
      }
      return store;
    },
    rows(id, query) {
      const key = `${id}\u0000${JSON.stringify(query)}`;
      const hit = live.get(key);
      if (hit) return hit.store;
      const db = dbs.get(id);
      const store = createStore<RowPage | "loading">(
        db ? page(db, query) : { rows: [], nextCursor: null, totalCount: 0 },
      );
      live.set(key, { databaseId: id, query, store });
      if (live.size > MAX_LIVE) live.delete(live.keys().next().value as string); // as-ok: size > 0
      return store;
    },
    async createRow(id, values = {}, at) {
      require("createRow", id);
      const db = must(id);
      const now = clock();
      const row: Row = {
        id: newId(),
        values: { ...values },
        order: orderFor(db, at),
        createdAt: now,
        updatedAt: now,
        ...(options.user ? { createdBy: options.user, updatedBy: options.user } : {}),
      };
      db.rows.push(row);
      sorted(db);
      changed(id, db);
      syncRowLinks(id, undefined, row);
      return row.id;
    },
    async updateRow(rowId, patch) {
      const db = dbOfRow(rowId);
      if (!db) throw new MuharrirError("E_NOT_FOUND", `Row "${rowId}" does not exist.`);
      const id = [...dbs.entries()].find(([, d]) => d === db)?.[0] ?? "";
      require("updateRow", id);
      const before = db.rows.find((r) => r.id === rowId);
      db.rows = db.rows.map((r) => {
        if (r.id !== rowId) return r;
        const values: Record<string, CellValue> = { ...r.values };
        for (const [k, v] of Object.entries(patch)) {
          if (v === null) delete values[k];
          else values[k] = v;
        }
        return stamp({ ...r, values });
      });
      changed(id, db);
      const after = db.rows.find((r) => r.id === rowId);
      if (after) syncRowLinks(id, before, after);
    },
    async deleteRows(rowIds) {
      const gone = new Set(rowIds);
      for (const [id, db] of dbs) {
        if (!db.rows.some((r) => gone.has(r.id))) continue;
        require("deleteRow", id);
        db.rows = db.rows.filter((r) => !gone.has(r.id));
        changed(id, db);
        pruneLinks(id, gone);
      }
    },
    async moveRow(rowId, at) {
      const db = dbOfRow(rowId);
      if (!db) throw new MuharrirError("E_NOT_FOUND", `Row "${rowId}" does not exist.`);
      const id = [...dbs.entries()].find(([, d]) => d === db)?.[0] ?? "";
      require("updateRow", id);
      const order = orderFor(db, at, rowId);
      db.rows = db.rows.map((r) => (r.id === rowId ? stamp({ ...r, order }) : r));
      sorted(db);
      changed(id, db);
    },
    async restoreRows(id, rows) {
      require("createRow", id);
      const db = must(id);
      const have = new Set(db.rows.map((r) => r.id));
      const restored = rows.filter((r) => !have.has(r.id));
      db.rows.push(...restored);
      sorted(db);
      changed(id, db);
      for (const r of restored) syncRowLinks(id, undefined, r);
    },
    async updateSchema(id, ops) {
      require("editSchema", id);
      const db = must(id);
      const previous = db.schema;
      const next = applySchemaOps(db.schema, db.rows, ops, { locale, now: clock(), titleOf });
      db.schema = next.schema;
      db.rows = [...next.rows];
      changed(id, db);
      syncPairs(id, previous);
    },
    async saveView(id, view: View) {
      require("editView", id);
      const db = must(id);
      const exists = db.schema.views.some((v) => v.id === view.id);
      db.schema = {
        ...db.schema,
        views: exists
          ? db.schema.views.map((v) => (v.id === view.id ? view : v))
          : [...db.schema.views, view],
      };
      changed(id, db);
    },
    async deleteView(id, viewId) {
      require("editView", id);
      const db = must(id);
      db.schema = { ...db.schema, views: db.schema.views.filter((v) => v.id !== viewId) };
      changed(id, db);
    },
    async createDatabase(init) {
      return create(init.name, init.template);
    },
    async duplicateDatabase(id) {
      const src = must(id);
      const copy = newId();
      const now = clock();
      dbs.set(copy, {
        schema: { ...src.schema, name: `${src.schema.name} (copy)` },
        rows: src.rows.map((r) => ({ ...r, id: newId(), createdAt: now, updatedAt: now })),
        version: 1,
      });
      return copy;
    },
    async titles(id, rowIds) {
      const out: Record<RowId, string> = {};
      for (const rowId of rowIds) {
        const title = titleOf(id, rowId);
        if (title !== null) out[rowId] = title;
      }
      return out;
    },
    async databases() {
      return [...dbs.entries()].map(([id, d]) => ({ id, name: d.schema.name }));
    },
    can: (action, id) => allowed(action, id),
  };
}
