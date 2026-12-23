import ts from "typescript";
import { type Finding, isTestFile, listFiles, read, rel } from "../finding.ts";

function isExported(node: ts.Node): boolean {
  return (
    ts.canHaveModifiers(node) &&
    (ts.getModifiers(node)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) ?? false)
  );
}

function hasDoc(node: ts.Node, sf: ts.SourceFile): boolean {
  const ranges = ts.getLeadingCommentRanges(sf.text, node.getFullStart()) ?? [];
  return ranges.some((r) => sf.text.slice(r.pos, r.end).startsWith("/**"));
}

/** Every exported declaration in `packages/*​/src` must carry a TSDoc comment (`docs/internals/conventions.md §5`). */
export function checkTsdoc(
  root: string,
  packages: readonly string[] = ["core", "react"],
): Finding[] {
  const findings: Finding[] = [];
  const files = listFiles(root, /\.(ts|tsx)$/).filter(
    (f) =>
      packages.some((p) => new RegExp(`packages[\\\\/]${p}[\\\\/]src[\\\\/]`).test(f)) &&
      !isTestFile(f) &&
      !/[\\/]internal[\\/]/.test(f) &&
      !/\.generated\./.test(f),
  );
  for (const file of files) {
    const text = read(file);
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    for (const stmt of sf.statements) {
      const named =
        ts.isFunctionDeclaration(stmt) ||
        ts.isClassDeclaration(stmt) ||
        ts.isInterfaceDeclaration(stmt) ||
        ts.isTypeAliasDeclaration(stmt) ||
        ts.isVariableStatement(stmt);
      if (!named || !isExported(stmt) || hasDoc(stmt, sf)) continue;
      const line = sf.getLineAndCharacterOfPosition(stmt.getStart()).line + 1;
      findings.push({
        check: "tsdoc",
        file: rel(root, file),
        line,
        message: "Exported declaration lacks a TSDoc comment.",
        severity: "error",
      });
    }
  }
  return findings;
}
