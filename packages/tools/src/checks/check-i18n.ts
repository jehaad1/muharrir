import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { Finding } from "../finding.ts";

type Catalogue = Readonly<Record<string, string>>;

/** Parameter names a message uses: `{name}` and the head of `{count, plural, …}` (not the plural branches' own text). */
export function paramsOf(message: string): string[] {
  const out = new Set<string>();
  let depth = 0;
  let head = "";
  for (const ch of message) {
    if (ch === "{") {
      depth++;
      if (depth === 1) head = "";
      continue;
    }
    if (ch === "}") {
      if (depth === 1) {
        const name = /^\s*(\w+)\s*(?:,|$)/.exec(head)?.[1];
        if (name) out.add(name);
      }
      depth--;
      continue;
    }
    if (depth === 1) head += ch;
  }
  return [...out].sort();
}

/** Problems of one catalogue pair (`base` is the reference language, usually English). */
export function compareCatalogues(
  name: string,
  base: Catalogue,
  other: Catalogue,
  otherName: string,
): Finding[] {
  const findings: Finding[] = [];
  const fail = (message: string, severity: Finding["severity"] = "error"): void => {
    findings.push({ check: "i18n", file: name, line: 1, message, severity });
  };
  for (const key of Object.keys(base)) {
    const b = base[key] ?? "";
    const o = other[key];
    if (o === undefined) {
      fail(`${otherName} is missing "${key}"`);
      continue;
    }
    if (o.trim() === "") fail(`${otherName} has an empty "${key}"`);
    const [pb, po] = [paramsOf(b), paramsOf(o)];
    if (pb.join() !== po.join())
      fail(
        `"${key}": parameters differ (${pb.join(", ") || "none"} vs ${po.join(", ") || "none"})`,
      );
    if (/plural/.test(b) && !/\bother\b/.test(o))
      fail(`"${key}": the ${otherName} plural has no "other" branch`);
    let balance = 0;
    for (const ch of o) balance += ch === "{" ? 1 : ch === "}" ? -1 : 0;
    if (balance !== 0) fail(`"${key}": unbalanced braces in ${otherName}`);
  }
  for (const key of Object.keys(other))
    if (!(key in base)) fail(`${otherName} has "${key}" which English does not`);
  return findings;
}

const CATALOGUES: readonly [string, string, string][] = [
  ["packages/core/src/i18n/locales/en.ts", "packages/core/src/i18n/locales/ar.ts", "core"],
  ["packages/database/src/i18n/en.ts", "packages/database/src/i18n/ar.ts", "database"],
  ["packages/ai/src/i18n/en.ts", "packages/ai/src/i18n/ar.ts", "ai"],
];

/** Locale completeness: Arabic has every English key, with the same parameters and a well-formed plural. */
export async function checkI18n(root: string): Promise<Finding[]> {
  const findings: Finding[] = [];
  for (const [enPath, arPath, label] of CATALOGUES) {
    const en = (await import(pathToFileURL(join(root, enPath)).href)) as Record<string, Catalogue>;
    const ar = (await import(pathToFileURL(join(root, arPath)).href)) as Record<string, Catalogue>;
    const base = en["en"] ?? en["enMessages"];
    const other = ar["ar"] ?? ar["arMessages"];
    if (!base || !other) {
      findings.push({
        check: "i18n",
        file: enPath,
        line: 1,
        message: `could not read the ${label} catalogues`,
        severity: "error",
      });
      continue;
    }
    findings.push(...compareCatalogues(enPath, base, other, "ar"));
  }
  return findings;
}
