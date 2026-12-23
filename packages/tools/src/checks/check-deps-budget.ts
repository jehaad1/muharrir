import { existsSync } from "node:fs";
import { join } from "node:path";
import { type Finding, read } from "../finding.ts";

/** Maximum unique runtime packages per workspace package (`docs/internals/profiles.md §6`). */
export const BUDGETS: Record<string, number> = { core: 25, react: 30, styles: 0 };

interface Pkg {
  readonly dependencies?: Record<string, string>;
  readonly optionalDependencies?: Record<string, string>;
}
interface LockEntry extends Pkg {
  readonly link?: boolean;
  readonly resolved?: string;
}

/** Counts the unique runtime packages reachable from a workspace package using the lockfile graph. */
export function countRuntimePackages(root: string, workspace: string): number {
  const lockPath = join(root, "package-lock.json");
  if (!existsSync(lockPath)) return 0;
  const lock = JSON.parse(read(lockPath)) as { packages: Record<string, LockEntry> };
  const seen = new Set<string>();
  const resolve = (from: string, dep: string): string | undefined => {
    let base = from;
    for (;;) {
      const cand = `${base ? `${base}/` : ""}node_modules/${dep}`;
      if (lock.packages[cand]) return cand;
      const idx = base.lastIndexOf("/node_modules/");
      if (idx === -1) {
        if (base.includes("node_modules/")) base = "";
        else if (base === "") return undefined;
        else base = "";
      } else base = base.slice(0, idx);
    }
  };
  const visit = (path: string): void => {
    const entry = lock.packages[path];
    if (!entry) return;
    for (const dep of Object.keys({ ...entry.dependencies, ...entry.optionalDependencies })) {
      const target = resolve(path, dep);
      if (!target || seen.has(target)) continue;
      const t = lock.packages[target];
      if (t?.link) continue;
      seen.add(target);
      visit(target);
    }
  };
  visit(`packages/${workspace}`);
  const names = new Set([...seen].map((p) => p.split("node_modules/").pop() ?? p));
  return names.size;
}

/** Fails when a package exceeds its runtime-dependency budget. */
export function checkDepsBudget(
  root: string,
  budgets: Record<string, number> = BUDGETS,
): Finding[] {
  const findings: Finding[] = [];
  for (const [ws, max] of Object.entries(budgets)) {
    const n = countRuntimePackages(root, ws);
    if (n > max) {
      findings.push({
        check: "deps-budget",
        file: `packages/${ws}/package.json`,
        line: 1,
        message: `${n} unique runtime packages exceeds the budget of ${max} (docs/internals/profiles.md §6).`,
        severity: "error",
      });
    }
  }
  return findings;
}
