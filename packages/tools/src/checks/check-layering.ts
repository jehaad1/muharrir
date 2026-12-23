import { type Finding, isTestFile, listFiles, read, rel } from "../finding.ts";

/** Allowed workspace dependencies per package (dependency direction, `docs/internals/architecture.md §3`). */
const ALLOWED: Record<string, readonly string[]> = {
  core: [],
  styles: [],
  react: ["core"],
  collab: ["core", "react"],
  ai: ["core", "react"],
  database: ["core", "react"],
  expo: ["core", "react"],
  export: ["core"],
  testing: ["core"],
  tools: [],
};
const IMPORT_RE =
  /(?:import|export)\s[^'"]*?from\s*["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)|import\s*["']([^"']+)["']/g;

/**
 * Enforces package dependency direction and the kernel seam: `@tiptap/*` and `prosemirror-*`
 * may only be imported from a `kernel/` directory (ADR-25); `core` never imports React.
 */
export function checkLayering(root: string): Finding[] {
  const findings: Finding[] = [];
  const files = listFiles(root, /\.(ts|tsx)$/).filter((f) =>
    /packages[\\/][^\\/]+[\\/]src[\\/]/.test(f),
  );
  for (const file of files) {
    const pkgMatch = /packages[\\/]([^\\/]+)[\\/]src/.exec(file);
    const pkg = pkgMatch?.[1] ?? "";
    const inKernel = /[\\/]kernel[\\/]/.test(file);
    const text = read(file);
    text.split("\n").forEach((line, i) => {
      IMPORT_RE.lastIndex = 0;
      let m: RegExpExecArray | null = IMPORT_RE.exec(line);
      while (m !== null) {
        const spec = m[1] ?? m[2] ?? m[3] ?? "";
        const add = (message: string) =>
          findings.push({
            check: "layering",
            file: rel(root, file),
            line: i + 1,
            message,
            severity: "error",
          });
        const isEngine = /^(@tiptap\/|prosemirror-)/.test(spec);
        if (isEngine && !inKernel && !isTestFile(file))
          add(`\`${spec}\` may only be imported from a kernel/ directory (kernel seam, ADR-25).`);
        if (pkg === "core" && /^react(-dom)?(\/|$)/.test(spec))
          add("`core` must not import React.");
        const ws = /^@muharrir\/([^/]+)/.exec(spec);
        if (ws?.[1] && pkg in ALLOWED && ws[1] !== pkg && !(ALLOWED[pkg] ?? []).includes(ws[1])) {
          add(`Package \`${pkg}\` must not depend on \`@muharrir/${ws[1]}\`.`);
        }
        m = IMPORT_RE.exec(line);
      }
    });
  }
  return findings;
}
