import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/** A single guardrail violation. */
export interface Finding {
  readonly check: string;
  readonly file: string;
  readonly line: number;
  readonly message: string;
  readonly severity: "error" | "warn";
}

/** Directories never scanned by any check. */
const IGNORED_DIRS = new Set([
  "node_modules",
  "dist",
  ".turbo",
  "coverage",
  ".git",
  ".screenshots",
  "playwright-report",
  "test-results",
  "fixtures",
]);

/** Recursively list files under `root` whose path matches `pattern` (ignored directories are skipped). */
export function listFiles(root: string, pattern: RegExp): string[] {
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      if (IGNORED_DIRS.has(name)) continue;
      const full = join(dir, name);
      const st = statSync(full);
      if (st.isDirectory()) walk(full);
      else if (pattern.test(full)) out.push(full);
    }
  };
  walk(root);
  return out.sort();
}

/** Read a file as UTF-8 text. */
export function read(file: string): string {
  return readFileSync(file, "utf8");
}

/** Path relative to `root`, always with forward slashes. */
export function rel(root: string, file: string): string {
  return relative(root, file).split("\\").join("/");
}

/** True for test/spec/type-test files, which are exempt from most source rules. */
export function isTestFile(file: string): boolean {
  return /\.(test|spec|test-d)\.(ts|tsx)$/.test(file) || /[\\/]tests?[\\/]/.test(file);
}
