import { existsSync } from "node:fs";
import { join } from "node:path";
import { type Finding, read } from "../finding.ts";

/** SPDX identifiers allowed in the *runtime* dependency tree (`docs/internals/profiles.md §6`). */
const ALLOWED = new Set([
  "MIT",
  "MIT-0",
  "ISC",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "Apache-2.0",
  "0BSD",
  "CC0-1.0",
  "Unlicense",
  "BlueOak-1.0.0",
  "Python-2.0",
  "CC-BY-4.0",
]);

interface LockEntry {
  readonly license?: string | { type?: string };
  readonly dev?: boolean;
  readonly devOptional?: boolean;
  readonly link?: boolean;
  readonly version?: string;
}

function licenseOk(raw: string): boolean {
  const alternatives = raw.replace(/[()]/g, "").split(/\s+OR\s+/i);
  const all = (alt: string) => alt.split(/\s+AND\s+/i).every((id) => ALLOWED.has(id.trim()));
  return alternatives.some(all);
}

/**
 * Fails when a non-dev package in `package-lock.json` has a license outside the allow-list
 * (GPL/AGPL/MPL/unknown). Dev-only tooling is reported separately by `licenses --dev`.
 */
export function checkLicenses(root: string): Finding[] {
  const lockPath = join(root, "package-lock.json");
  if (!existsSync(lockPath)) return [];
  const lock = JSON.parse(read(lockPath)) as { packages?: Record<string, LockEntry> };
  const findings: Finding[] = [];
  for (const [path, entry] of Object.entries(lock.packages ?? {})) {
    if (path === "" || entry.link || entry.dev === true) continue;
    if (!path.includes("node_modules/")) continue;
    const lic = typeof entry.license === "string" ? entry.license : entry.license?.type;
    const name = path.split("node_modules/").pop() ?? path;
    if (entry.devOptional === true && !lic) continue;
    if (!lic) {
      findings.push({
        check: "licenses",
        file: "package-lock.json",
        line: 1,
        message: `${name}: no license declared.`,
        severity: "error",
      });
    } else if (!licenseOk(lic)) {
      findings.push({
        check: "licenses",
        file: "package-lock.json",
        line: 1,
        message: `${name}: license "${lic}" is not in the runtime allow-list.`,
        severity: "error",
      });
    }
  }
  return findings;
}
