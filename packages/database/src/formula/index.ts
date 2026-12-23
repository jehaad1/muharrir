import type { CellValue, Field, Row } from "../model.ts";
import { type Computed, cellOf, type FormulaErrorValue } from "../values.ts";
import { evaluate, isKnownFunction } from "./evaluate.ts";
import { FUNCTIONS } from "./functions.ts";
import { collectRefs, type FieldRef, type Node, parseFormula } from "./parser.ts";
import { type Env, Fail, isDate, isList, MAX_STEPS, type Val } from "./value.ts";

export { FUNCTIONS, type FunctionDef } from "./functions.ts";
export type { FormulaSyntaxError } from "./lexer.ts";
export { type FieldRef, type Node, type ParseResult, parseFormula } from "./parser.ts";

type FormulaField = Extract<Field, { type: "formula" }>;
type CellOut = CellValue | FormulaErrorValue;

const DAY = 86_400_000;

/** Context of a formula run. */
export interface FormulaContext {
  readonly locale: string;
  readonly now: number;
  /** Already computed values of other fields (rollups): formulas may read them. */
  readonly base?: Computed;
}

const fail = (code: string, message: string): FormulaErrorValue => ({ error: code, message });

/** A stored cell → what formulas compute with. */
function toVal(field: Field, cell: CellOut): Val {
  if (cell === null || cell === undefined) return null;
  if (typeof cell === "object" && !Array.isArray(cell) && "error" in cell)
    throw new Fail("#ERR", `Field "${field.name}" has an error: ${cell.error}`);
  switch (field.type) {
    case "date":
    case "createdAt":
    case "updatedAt": {
      const t =
        typeof cell === "string"
          ? cell
          : typeof cell === "object" && !Array.isArray(cell) && "start" in cell
            ? cell.start
            : "";
      const ms = /^\d{4}-\d{2}-\d{2}$/.test(t) ? Date.parse(`${t}T00:00:00Z`) : Date.parse(t);
      return Number.isNaN(ms) ? null : { date: ms };
    }
    case "select":
      return typeof cell === "string"
        ? (field.options.find((o) => o.id === cell)?.label ?? cell)
        : null;
    case "multiSelect":
      return Array.isArray(cell)
        ? cell.map((id) => field.options.find((o) => o.id === id)?.label ?? String(id))
        : [];
    case "files":
      return Array.isArray(cell)
        ? cell.map((f) => (typeof f === "object" ? (f as { name: string }).name : String(f)))
        : []; // as-ok: FileRef
    case "formula":
      return typeof cell === "object" && !Array.isArray(cell) && "start" in cell
        ? null
        : (cell as Val); // as-ok: computed values are Val-compatible
    default:
      return Array.isArray(cell) ? cell.map(String) : typeof cell === "object" ? null : cell;
  }
}

/** A formula result → the cell value for the field's `resultType`. */
function toCell(field: FormulaField, v: Val): CellOut {
  if (v === null) return null;
  switch (field.resultType) {
    case "number":
      if (typeof v !== "number") throw new Fail("#TYPE", "The formula should produce a number.");
      return Number.isFinite(v) ? v : fail("#NUM", "The result is not a finite number.");
    case "boolean":
      if (typeof v !== "boolean")
        throw new Fail("#TYPE", "The formula should produce true or false.");
      return v;
    case "date": {
      if (!isDate(v)) throw new Fail("#TYPE", "The formula should produce a date.");
      return v.date % DAY === 0
        ? new Date(v.date).toISOString().slice(0, 10)
        : new Date(v.date).toISOString();
    }
    default:
      return isList(v)
        ? v.map(String).join(", ")
        : isDate(v)
          ? new Date(v.date).toISOString().slice(0, 10)
          : String(v);
  }
}

/**
 * Compute every formula field of every row. Fields are evaluated in dependency order; cycles (and anything that
 * depends on one) become `#CYCLE`; a missing field is `#REF`; a parse error is `#ERR`. Never throws.
 *
 * @example
 * const computed = computeFormulas(rows, fields, { locale: "en", now: Date.now() });
 * @since 1.0.0
 */
export function computeFormulas(
  rows: readonly Row[],
  fields: readonly Field[],
  ctx: FormulaContext,
): Computed {
  const formulas = fields.filter((f): f is FormulaField => f.type === "formula");
  const out = new Map<string, Record<string, CellOut>>();
  if (formulas.length === 0) return out;
  const byName = new Map(fields.map((f) => [f.name, f]));
  const asts = new Map<string, { ast: Node } | { error: FormulaErrorValue }>();
  for (const f of formulas) {
    const parsed = parseFormula(f.expression);
    asts.set(f.id, parsed.ok ? { ast: parsed.ast } : { error: fail("#ERR", parsed.error.message) });
  }
  // Field-level dependency order (DFS); a back edge marks the whole cycle.
  const order: FormulaField[] = [];
  const state = new Map<string, "visiting" | "done">();
  const cyclic = new Set<string>();
  const visit = (f: FormulaField, path: readonly string[]): void => {
    const st = state.get(f.id);
    if (st === "done") return;
    if (st === "visiting") {
      for (const id of path.slice(path.indexOf(f.id))) cyclic.add(id);
      return;
    }
    state.set(f.id, "visiting");
    const parsed = asts.get(f.id);
    if (parsed && "ast" in parsed) {
      for (const ref of collectRefs(parsed.ast)) {
        const dep = byName.get(ref.name);
        if (dep?.type === "formula") {
          visit(dep, [...path, f.id]);
          if (cyclic.has(dep.id) && !cyclic.has(f.id) && path.includes(dep.id)) cyclic.add(f.id);
        }
      }
    }
    state.set(f.id, "done");
    order.push(f);
  };
  for (const f of formulas) visit(f, []);
  // Anything that (transitively) reads a cyclic field is `#CYCLE` too.
  for (let changed = true; changed; ) {
    changed = false;
    for (const f of order) {
      const parsed = asts.get(f.id);
      if (cyclic.has(f.id) || !parsed || !("ast" in parsed)) continue;
      if (collectRefs(parsed.ast).some((r) => cyclic.has(byName.get(r.name)?.id ?? ""))) {
        cyclic.add(f.id);
        changed = true;
      }
    }
  }
  for (const row of rows) {
    const mine: Record<string, CellOut> = {};
    out.set(row.id, mine);
    for (const f of order) {
      const parsed = asts.get(f.id);
      if (!parsed) continue;
      if ("error" in parsed) {
        mine[f.id] = parsed.error;
        continue;
      }
      if (cyclic.has(f.id)) {
        mine[f.id] = fail("#CYCLE", "This formula depends on itself.");
        continue;
      }
      const env: Env = {
        now: ctx.now,
        locale: ctx.locale,
        steps: MAX_STEPS,
        prop: (name) => {
          const field = byName.get(name);
          if (!field) throw new Fail("#REF", `There is no field called "${name}".`);
          return toVal(
            field,
            field.type === "formula"
              ? (mine[field.id] ?? null)
              : cellOf(row, field, {
                  locale: ctx.locale,
                  now: ctx.now,
                  ...(ctx.base ? { computed: ctx.base } : {}),
                }),
          );
        },
      };
      try {
        mine[f.id] = toCell(f, evaluate(parsed.ast, env));
      } catch (e) {
        if (e instanceof Fail) mine[f.id] = fail(e.code, e.message);
        else throw e;
      }
    }
  }
  return out;
}

/** Names of the fields a formula reads (for the dependency list and validation). */
export function fieldRefs(expression: string): readonly FieldRef[] {
  const parsed = parseFormula(expression);
  return parsed.ok ? collectRefs(parsed.ast) : [];
}

/**
 * Check a formula against a field list without a row: syntax, unknown functions, unknown fields. Returns the first
 * problem with its position (the editor underlines it) or `null`.
 * @example
 * ```tsx
 * import { validateFormula } from "@muharrir/database";
 *
 * validateFormula("prop(\"Price\") * 2", [{ id: "p", name: "Price", type: "number" }]); // null: no mistake
 * ```
 */
export function validateFormula(
  expression: string,
  fields: readonly Field[],
  selfId?: string,
): { readonly message: string; readonly pos: number } | null {
  const parsed = parseFormula(expression);
  if (!parsed.ok) return parsed.error;
  const names = new Map(fields.map((f) => [f.name, f.id]));
  const walk = (n: Node): { message: string; pos: number } | null => {
    if (n.k === "call" && !isKnownFunction(n.name))
      return { message: `Unknown function ${n.name}().`, pos: n.pos };
    const kids: readonly Node[] =
      n.k === "call"
        ? n.args
        : n.k === "unary"
          ? [n.arg]
          : n.k === "binary"
            ? [n.l, n.r]
            : n.k === "cond"
              ? [n.test, n.then, n.else]
              : [];
    for (const k of kids) {
      const r = walk(k);
      if (r) return r;
    }
    return null;
  };
  const bad = walk(parsed.ast);
  if (bad) return bad;
  for (const ref of collectRefs(parsed.ast)) {
    const id = names.get(ref.name);
    if (id === undefined)
      return { message: `There is no field called "${ref.name}".`, pos: ref.pos };
    if (id === selfId) return { message: "A formula cannot read itself.", pos: ref.pos };
  }
  return null;
}

/** Rewrite `prop("Old")` to `prop("New")` (call when a field is renamed so formulas keep working). */
export function renameFieldRef(expression: string, from: string, to: string): string {
  const refs = fieldRefs(expression).filter((r) => r.name === from);
  let out = expression;
  for (const r of [...refs].reverse())
    out = `${out.slice(0, r.pos)}${JSON.stringify(to)}${out.slice(r.end)}`;
  return out;
}

/** Function names with their signature and one-line docs, grouped (autocomplete + the formula help panel). */
export const formulaFunctionList = (): readonly {
  readonly name: string;
  readonly sig: string;
  readonly doc: string;
  readonly group: string;
}[] => [
  { name: "prop", sig: 'prop("Field")', doc: "The value of a field in this row.", group: "logic" },
  { name: "if", sig: "if(condition, then, else)", doc: "Choose a value.", group: "logic" },
  {
    name: "ifs",
    sig: "ifs(c1, v1, c2, v2, …, otherwise?)",
    doc: "First matching condition wins.",
    group: "logic",
  },
  { name: "and", sig: "and(a, b, …)", doc: "All true.", group: "logic" },
  { name: "or", sig: "or(a, b, …)", doc: "Any true.", group: "logic" },
  ...Object.entries(FUNCTIONS).map(([name, f]) => ({
    name,
    sig: f.sig,
    doc: f.doc,
    group: f.group,
  })),
];
