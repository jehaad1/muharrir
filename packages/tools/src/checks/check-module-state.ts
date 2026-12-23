import ts from "typescript";
import { type Finding, isTestFile, listFiles, read, rel } from "../finding.ts";

const MUTABLE_INIT = /^(new (Map|Set|WeakMap|WeakSet|Array)\b|\[\s*\]|\{\s*\})/;

/**
 * Detects module-level mutable state (breaks pages with several editors):
 * top-level `let`/`var` and `const` bound to a fresh Map/Set/array/object literal.
 * Opt out with a `// module-state-ok: <reason>` comment on the preceding line.
 */
export function checkModuleState(root: string): Finding[] {
  const findings: Finding[] = [];
  const files = listFiles(root, /\.(ts|tsx)$/).filter(
    (f) =>
      /packages[\\/][^\\/]+[\\/]src[\\/]/.test(f) &&
      !isTestFile(f) &&
      !/packages[\\/]tools/.test(f),
  );
  for (const file of files) {
    const text = read(file);
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const lines = text.split("\n");
    for (const stmt of sf.statements) {
      if (!ts.isVariableStatement(stmt)) continue;
      const line = sf.getLineAndCharacterOfPosition(stmt.getStart()).line;
      const prev = lines[line - 1] ?? "";
      if (/module-state-ok:/.test(prev)) continue;
      const flags = stmt.declarationList.flags;
      const isConst = (flags & ts.NodeFlags.Const) !== 0;
      for (const decl of stmt.declarationList.declarations) {
        const mutable =
          !isConst ||
          (decl.initializer !== undefined &&
            MUTABLE_INIT.test(decl.initializer.getText(sf).trim()));
        if (mutable) {
          findings.push({
            check: "module-state",
            file: rel(root, file),
            line: line + 1,
            message: `Module-level mutable state \`${decl.name.getText(sf)}\`: use the per-editor store (or add "// module-state-ok: reason").`,
            severity: "error",
          });
        }
      }
    }
  }
  return findings;
}
