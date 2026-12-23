import { resolve } from "node:path";
import { checkCss } from "./checks/check-css.ts";
import { checkDepsBudget } from "./checks/check-deps-budget.ts";
import { checkEdgeCases } from "./checks/check-edge-cases.ts";
import { checkFileSize } from "./checks/check-file-size.ts";
import { checkGeometryCalls } from "./checks/check-geometry-calls.ts";
import { checkHtmlSinks } from "./checks/check-html-sinks.ts";
import { checkI18n } from "./checks/check-i18n.ts";
import { checkLayering } from "./checks/check-layering.ts";
import { checkLicenses } from "./checks/check-licenses.ts";
import { checkModuleState } from "./checks/check-module-state.ts";
import { checkTsdoc } from "./checks/check-tsdoc.ts";
import type { Finding } from "./finding.ts";

const only = process.argv.find((a) => a.startsWith("--only="))?.slice(7);
const root = resolve(process.argv.find((a, i) => i > 1 && !a.startsWith("--")) ?? process.cwd());
const checks: ReadonlyArray<readonly [string, (r: string) => Finding[] | Promise<Finding[]>]> = [
  ["css", checkCss],
  ["module-state", checkModuleState],
  ["html-sinks", checkHtmlSinks],
  ["layering", checkLayering],
  ["file-size", (r) => checkFileSize(r)],
  ["geometry", checkGeometryCalls],
  ["tsdoc", (r) => checkTsdoc(r)],
  ["licenses", checkLicenses],
  ["deps-budget", (r) => checkDepsBudget(r)],
  ["edge-cases", checkEdgeCases],
  ["i18n", checkI18n],
];

let errors = 0;
let warns = 0;
for (const [name, run] of checks) {
  if (only && name !== only) continue;
  const findings = await run(root);
  const e = findings.filter((f) => f.severity === "error").length;
  const w = findings.length - e;
  errors += e;
  warns += w;
  console.log(
    `${e === 0 ? "ok  " : "FAIL"} ${name}${findings.length ? ` (${e} errors, ${w} warnings)` : ""}`,
  );
  for (const f of findings)
    console.log(`  ${f.severity === "error" ? "✗" : "!"} ${f.file}:${f.line} ${f.message}`);
}
console.log(
  errors === 0 ? `\nAll guardrails passed (${warns} warnings).` : `\n${errors} guardrail error(s).`,
);
process.exit(errors === 0 ? 0 : 1);
