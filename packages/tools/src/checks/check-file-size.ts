import { type Finding, isTestFile, listFiles, read, rel } from "../finding.ts";

/** Files over 500 lines are errors, over 300 warnings (`docs/internals/conventions.md §5`). Tests and generated files are exempt. */
export function checkFileSize(root: string, hard = 500, soft = 300): Finding[] {
  const findings: Finding[] = [];
  const files = listFiles(root, /\.(ts|tsx|css)$/).filter(
    (f) =>
      /packages[\\/][^\\/]+[\\/]src[\\/]/.test(f) && !isTestFile(f) && !/\.generated\./.test(f),
  );
  for (const file of files) {
    const n = read(file).split("\n").length;
    if (n > hard)
      findings.push({
        check: "file-size",
        file: rel(root, file),
        line: 1,
        message: `${n} lines (> ${hard}): split the file.`,
        severity: "error",
      });
    else if (n > soft)
      findings.push({
        check: "file-size",
        file: rel(root, file),
        line: 1,
        message: `${n} lines (> ${soft}): consider splitting.`,
        severity: "warn",
      });
  }
  return findings;
}
