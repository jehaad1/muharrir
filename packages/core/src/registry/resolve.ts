import { MuharrirError } from "../internal/errors.ts";
import type { AnyFeature, PresetDefinition } from "./types.ts";

/** A feature chosen for an editor together with its merged options. */
export interface ResolvedFeature {
  readonly def: AnyFeature;
  readonly options: Readonly<Record<string, unknown>>;
}

/** A non-fatal resolution finding (dependent auto-disabled, etc.). */
export interface ResolveIssue {
  readonly code: "missing-requirement" | "unknown-feature" | "conflict";
  readonly feature: string;
  readonly message: string;
}

/** Input to {@link resolveFeatures}. */
export interface ResolveInput {
  readonly preset: PresetDefinition;
  readonly catalogue: ReadonlyMap<string, AnyFeature>;
  /** Per-feature toggle: `false` removes, `true` enables, object merges options. */
  readonly features?: Readonly<
    Record<string, boolean | Readonly<Record<string, unknown>> | undefined>
  >;
  /** Extra/replacement features (custom blocks). */
  readonly extend?: readonly AnyFeature[];
  /** Always-on feature ids. */
  readonly system: readonly string[];
  /** Throw on unmet requirements instead of auto-disabling dependents. */
  readonly strict?: boolean;
}

/** Output of {@link resolveFeatures}: dependency-ordered features. */
export interface Resolved {
  readonly features: readonly ResolvedFeature[];
  readonly issues: readonly ResolveIssue[];
}

function distance(a: string, b: string): number {
  const dp = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0] ?? 0;
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j] ?? 0;
      dp[j] = Math.min(
        (dp[j] ?? 0) + 1,
        (dp[j - 1] ?? 0) + 1,
        prev + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      prev = tmp;
    }
  }
  return dp[b.length] ?? 0;
}

function suggest(id: string, known: Iterable<string>): string {
  let best: string | null = null;
  let bestD = 3;
  for (const k of known) {
    const d = distance(id.toLowerCase(), k.toLowerCase());
    if (d < bestD) {
      bestD = d;
      best = k;
    }
  }
  return best ? ` Did you mean "${best}"?` : "";
}

type Selected = Map<string, { def: AnyFeature; options: Record<string, unknown> }>;

/** Step 1: preset → toggles → extensions into a selection. */
function select(input: ResolveInput, catalogue: ReadonlyMap<string, AnyFeature>): Selected {
  const selected: Selected = new Map();
  const add = (id: string, override?: object): void => {
    const def = catalogue.get(id);
    if (!def) {
      throw new MuharrirError(
        "E_FEATURE",
        `Unknown feature "${id}".${suggest(id, catalogue.keys())}`,
        { id },
      );
    }
    const prev = selected.get(id);
    selected.set(id, {
      def,
      options: { ...(prev?.options ?? def.options ?? {}), ...(override ?? {}) },
    });
  };
  for (const id of input.system) add(id);
  for (const entry of input.preset.features) {
    if (typeof entry === "string") add(entry);
    else add(entry[0], entry[1]);
  }
  for (const [id, toggle] of Object.entries(input.features ?? {})) {
    if (toggle === undefined) continue;
    if (!catalogue.has(id)) {
      throw new MuharrirError(
        "E_FEATURE",
        `Unknown feature "${id}" in "features".${suggest(id, catalogue.keys())}`,
        { id },
      );
    }
    if (toggle === false) {
      if (input.system.includes(id)) {
        throw new MuharrirError(
          "E_FEATURE",
          `Feature "${id}" is required by the core and cannot be disabled.`,
          { id },
        );
      }
      selected.delete(id);
    } else add(id, toggle === true ? undefined : toggle);
  }
  for (const def of input.extend ?? []) {
    selected.set(def.id, {
      def,
      options: { ...(def.options ?? {}), ...(selected.get(def.id)?.options ?? {}) },
    });
  }
  return selected;
}

/** Step 2: disable dependents of missing features (or throw when strict) until stable. */
function enforceRequirements(selected: Selected, strict: boolean, issues: ResolveIssue[]): void {
  let changed = true;
  while (changed) {
    changed = false;
    for (const [id, { def }] of selected) {
      const missing = (def.requires ?? []).filter((r) => !selected.has(r));
      if (missing.length === 0) continue;
      const message = `Feature "${id}" requires ${missing.map((m) => `"${m}"`).join(", ")}; enable ${missing
        .map((m) => `features: { ${m}: true }`)
        .join(" and ")}.`;
      if (strict) throw new MuharrirError("E_FEATURE", message, { id, missing });
      issues.push({
        code: "missing-requirement",
        feature: id,
        message: `${message} "${id}" was disabled.`,
      });
      selected.delete(id);
      changed = true;
    }
  }
}

/** Step 3: declared conflicts are configuration errors. */
function checkConflicts(selected: Selected): void {
  for (const [id, { def }] of selected) {
    for (const other of def.conflicts ?? []) {
      if (selected.has(other)) {
        throw new MuharrirError(
          "E_FEATURE",
          `Feature "${id}" conflicts with "${other}"; disable one of them.`,
          { id, other },
        );
      }
    }
  }
}

/** Step 4: stable topological order by `requires`; `blockAttrs` last (it reads every block declaration). */
function order(selected: Selected): ResolvedFeature[] {
  const out: ResolvedFeature[] = [];
  const state = new Map<string, "visiting" | "done">();
  const visit = (id: string): void => {
    if (state.get(id) === "done") return;
    if (state.get(id) === "visiting")
      throw new MuharrirError("E_FEATURE", `Feature dependency cycle at "${id}".`, { id });
    state.set(id, "visiting");
    const entry = selected.get(id);
    if (!entry) return;
    for (const req of entry.def.requires ?? []) visit(req);
    state.set(id, "done");
    out.push({ def: entry.def, options: entry.options });
  };
  for (const id of selected.keys()) visit(id);
  const attrsIndex = out.findIndex((f) => f.def.id === "blockAttrs");
  const [attrs] = attrsIndex >= 0 ? out.splice(attrsIndex, 1) : [];
  if (attrs) out.push(attrs);
  return out;
}

/** Resolve a preset + toggles + extensions into an ordered, validated feature list. */
export function resolveFeatures(input: ResolveInput): Resolved {
  const catalogue = new Map(input.catalogue);
  for (const def of input.extend ?? []) catalogue.set(def.id, def);
  const issues: ResolveIssue[] = [];
  const selected = select(input, catalogue);
  enforceRequirements(selected, input.strict ?? false, issues);
  checkConflicts(selected);
  return { features: order(selected), issues };
}
