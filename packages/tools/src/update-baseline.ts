import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { edgeCaseCoverage } from "./checks/check-edge-cases.ts";

/** Raise the edge-case coverage ratchet (`tools/ec-baseline.json`) to the current covered count. */
const root = process.cwd();
const cov = edgeCaseCoverage(root);
writeFileSync(
  join(root, "tools", "ec-baseline.json"),
  `${JSON.stringify({ covered: cov.covered.length, total: cov.total }, null, 2)}\n`,
);
console.log(`ec-baseline: ${cov.covered.length}/${cov.total}`);
