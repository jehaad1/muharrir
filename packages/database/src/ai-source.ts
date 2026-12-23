import type { Store } from "@muharrir/core";
import type { DatabaseAdapter } from "./adapter.ts";
import { operatorsFor } from "./filter.ts";
import { computeFormulas } from "./formula/index.ts";
import type { Field, FilterCondition, FilterOp, SortSpec } from "./model.ts";
import { cellOf, cellText, foldText, isFormulaError } from "./values.ts";

/** One condition of `query_database` (by field name). Structurally identical to `@muharrir/ai`'s `ToolCondition`. */
export interface AiCondition {
  readonly field: string;
  readonly op: string;
  readonly value?: unknown;
}

/**
 * The shape `@muharrir/ai`'s `databaseTools()` consumes (kept structural so `@muharrir/database` never imports the AI package:
 * the packages only meet in the host's code).
 */
export interface DatabaseAiSource {
  list(): Promise<readonly { readonly id: string; readonly name: string }[]>;
  schema(databaseId: string): Promise<{
    readonly name: string;
    readonly fields: readonly {
      readonly name: string;
      readonly type: string;
      readonly options?: readonly string[];
    }[];
    readonly views: readonly string[];
  } | null>;
  query(
    databaseId: string,
    query: {
      readonly search?: string;
      readonly filter?: readonly AiCondition[];
      readonly sort?: readonly { readonly field: string; readonly dir: "asc" | "desc" }[];
      readonly fields?: readonly string[];
      readonly limit: number;
    },
  ): Promise<
    | {
        readonly ok: true;
        readonly total: number;
        readonly rows: readonly Readonly<Record<string, string>>[];
      }
    | { readonly ok: false; readonly message: string }
  >;
}

/** Options of {@link databaseAiSource}. */
export interface DatabaseAiSourceOptions {
  /** Databases the model may read. Anything else is "not found" (an allow-list, not a hint). */
  readonly databases: readonly string[];
  readonly locale?: string;
  /** "Now" for relative dates and formulas (default: the real clock). */
  readonly now?: () => number;
  /** Give up waiting for the adapter after this long (ms). */
  readonly timeoutMs?: number;
}

function settled<T>(store: Store<T | "loading">, timeoutMs: number): Promise<T | null> {
  return new Promise((resolve) => {
    const first = store.getSnapshot();
    if (first !== "loading") return resolve(first);
    const timer = setTimeout(() => {
      off();
      resolve(null);
    }, timeoutMs);
    const off = store.subscribe(() => {
      const v = store.getSnapshot();
      if (v === "loading") return;
      clearTimeout(timer);
      off();
      resolve(v);
    });
  });
}

// module-state-ok: immutable allow-list of filter operators
const OPS: ReadonlySet<string> = new Set<FilterOp>([
  "is",
  "isNot",
  "contains",
  "notContains",
  "startsWith",
  "endsWith",
  "isEmpty",
  "isNotEmpty",
  "eq",
  "neq",
  "gt",
  "gte",
  "lt",
  "lte",
  "before",
  "after",
  "onOrBefore",
  "onOrAfter",
  "within",
  "hasAny",
  "hasAll",
  "hasNone",
  "checked",
  "unchecked",
]);

/**
 * Expose databases to the AI (`databaseTools(databaseAiSource(adapter, …))` from `@muharrir/ai`) through the SAME adapter the
 * UI uses, so the viewer's permissions decide what the model can read. Field names and select labels (not ids) are the
 * vocabulary; bad names or operators come back as messages the model can correct.
 *
 * @example
 * const tools = databaseTools(databaseAiSource(adapter, { databases: ["tasks"] }));
 * @since 1.0.0
 */
export function databaseAiSource(
  adapter: DatabaseAdapter,
  options: DatabaseAiSourceOptions,
): DatabaseAiSource {
  const locale = options.locale ?? "en";
  const now = options.now ?? Date.now;
  const timeout = options.timeoutMs ?? 5000;
  const allowed = new Set(options.databases);
  const load = async (id: string) =>
    allowed.has(id) ? settled(adapter.schema(id), timeout) : null;
  const named = (fields: readonly Field[], name: string): Field | undefined =>
    fields.find((f) => foldText(f.name, locale) === foldText(name, locale));

  return {
    async list() {
      const out: { id: string; name: string }[] = [];
      for (const id of allowed) {
        const s = await load(id);
        if (s && s !== "notFound") out.push({ id, name: s.name });
      }
      return out;
    },
    async schema(id) {
      const s = await load(id);
      if (!s || s === "notFound") return null;
      return {
        name: s.name,
        fields: s.fields.map((f) => ({
          name: f.name,
          type: f.type,
          ...(f.type === "select" || f.type === "multiSelect"
            ? { options: f.options.map((o) => o.label) }
            : {}),
        })),
        views: s.views.map((v) => v.name),
      };
    },
    async query(id, q) {
      const schema = await load(id);
      if (!schema || schema === "notFound")
        return { ok: false, message: `No database "${id}" is available.` };
      const conditions: FilterCondition[] = [];
      for (const c of q.filter ?? []) {
        const field = named(schema.fields, c.field);
        if (!field)
          return {
            ok: false,
            message: `Unknown field "${c.field}". Fields: ${schema.fields.map((f) => f.name).join(", ")}.`,
          };
        if (!OPS.has(c.op) || !operatorsFor(field).includes(c.op as FilterOp))
          return {
            ok: false,
            message: `Operator "${c.op}" does not apply to ${field.type} field "${field.name}". Use one of: ${operatorsFor(field).join(", ")}.`,
          };
        let value = c.value;
        if (field.type === "select" || field.type === "multiSelect") {
          const labels = (Array.isArray(value) ? value : [value]).map(String);
          const ids = labels.map(
            (l) => field.options.find((o) => foldText(o.label, locale) === foldText(l, locale))?.id,
          );
          const bad = labels.find((_, i) => ids[i] === undefined);
          if (bad !== undefined && value !== undefined && value !== "")
            return {
              ok: false,
              message: `"${bad}" is not an option of "${field.name}". Options: ${field.options.map((o) => o.label).join(", ")}.`,
            };
          value = Array.isArray(c.value) ? ids : ids[0];
        }
        conditions.push({ kind: "condition", field: field.id, op: c.op as FilterOp, value });
      }
      const sort: SortSpec[] = [];
      for (const s of q.sort ?? []) {
        const field = named(schema.fields, s.field);
        if (!field) return { ok: false, message: `Cannot sort by unknown field "${s.field}".` };
        sort.push({ field: field.id, dir: s.dir });
      }
      const wanted =
        q.fields?.map((n) => named(schema.fields, n)).filter((f): f is Field => f !== undefined) ??
        schema.fields;
      const page = await settled(
        adapter.rows(id, {
          limit: q.limit,
          ...(conditions.length > 0
            ? { filter: { kind: "group", mode: "and", items: conditions } }
            : {}),
          ...(sort.length > 0 ? { sort } : {}),
          ...(q.search ? { search: q.search } : {}),
        }),
        timeout,
      );
      if (!page) return { ok: false, message: "The database did not answer in time." };
      const ctx = {
        locale,
        now: now(),
        computed: computeFormulas(page.rows, schema.fields, { locale, now: now() }),
      };
      return {
        ok: true,
        total: page.totalCount,
        rows: page.rows.map((row) =>
          Object.fromEntries(
            wanted.map((f) => {
              const v = cellOf(row, f, ctx);
              return [f.name, isFormulaError(v) ? v.error : cellText(f, v, ctx)];
            }),
          ),
        ),
      };
    },
  };
}
