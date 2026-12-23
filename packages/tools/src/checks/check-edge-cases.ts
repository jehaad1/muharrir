import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type Finding, listFiles, read } from "../finding.ts";

/** Result of scanning the edge-case catalogue against test names. */
export interface EdgeCaseCoverage {
  readonly total: number;
  readonly covered: readonly string[];
  readonly uncovered: readonly string[];
}

/** Extract `EC-*` ids from the catalogue and match them against ids mentioned in test files. */
export function edgeCaseCoverage(root: string): EdgeCaseCoverage {
  const doc = join(root, "docs", "internals", "edge-cases.md");
  if (!existsSync(doc)) return { total: 0, covered: [], uncovered: [] };
  const ids = new Set<string>();
  for (const m of read(doc).matchAll(/^\| (EC-[A-Z0-9]+-\d+)\s/gm)) if (m[1]) ids.add(m[1]);
  const mentioned = new Set<string>();
  const tests = listFiles(root, /\.(test|spec|test-d)\.(ts|tsx)$/);
  for (const file of tests)
    for (const m of readFileSync(file, "utf8").matchAll(/EC-[A-Z0-9]+-\d+/g)) mentioned.add(m[0]);
  const all = [...ids].sort();
  return {
    total: all.length,
    covered: all.filter((i) => mentioned.has(i)),
    uncovered: all.filter((i) => !mentioned.has(i)),
  };
}

/**
 * Ratchet: the number of covered edge cases may never decrease below the committed baseline
 * (`tools/ec-baseline.json`). Run `node packages/tools/src/update-baseline.ts` to raise it.
 */
export function checkEdgeCases(root: string): Finding[] {
  const cov = edgeCaseCoverage(root);
  const baselinePath = join(root, "tools", "ec-baseline.json");
  const baseline = existsSync(baselinePath)
    ? (JSON.parse(read(baselinePath)) as { covered: number }).covered
    : 0;
  if (cov.covered.length < baseline) {
    return [
      {
        check: "edge-cases",
        file: "docs/internals/edge-cases.md",
        line: 1,
        message: `Edge-case test coverage dropped: ${cov.covered.length} < baseline ${baseline}.`,
        severity: "error",
      },
    ];
  }
  return [];
}
