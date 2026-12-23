import { type Finding, isTestFile, listFiles, read, rel } from "../finding.ts";

/**
 * APIs that turn a string into live markup or code. Library code must not use them with dynamic data (`docs/internals/edge-cases.md`
 * EC-SEC-07: Trusted Types and strict-CSP hosts): a hit needs `// html-sink-ok: <why the string is safe>` (or a
 * Biome `noDangerouslySetInnerHtml` ignore carrying a reason) on one of the two preceding lines.
 */
const SINKS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\.innerHTML\s*=(?!=)/, "innerHTML assignment"],
  [/\.outerHTML\s*=(?!=)/, "outerHTML assignment"],
  [/\binsertAdjacentHTML\s*\(/, "insertAdjacentHTML"],
  [/\bdocument\.write(?:ln)?\s*\(/, "document.write"],
  [/\bdangerouslySetInnerHTML\b/, "dangerouslySetInnerHTML"],
  [/\bsrcdoc\b\s*[=:]/, "iframe srcdoc"],
  [/\beval\s*\(/, "eval"],
  [/\bnew\s+Function\s*\(/, "new Function"],
  [/\bsetTimeout\s*\(\s*["'`]/, "setTimeout with a string"],
];

const OK = /html-sink-ok:|biome-ignore lint\/security\/noDangerouslySetInnerHtml:\s*\S/;

/** Flags unreviewed string-to-markup/code sinks in library sources (tests, tools and generated code are exempt). */
export function checkHtmlSinks(root: string): Finding[] {
  const findings: Finding[] = [];
  const files = listFiles(root, /\.(ts|tsx)$/).filter(
    (f) =>
      /packages[\\/][^\\/]+[\\/]src[\\/]/.test(f) &&
      !isTestFile(f) &&
      !/packages[\\/](tools|testing)[\\/]/.test(f),
  );
  for (const file of files) {
    const lines = read(file).split("\n");
    lines.forEach((line, i) => {
      const code = line.replace(/\/\/.*$/, "");
      if (/^\s*(\*|\/\*)/.test(line)) return; // documentation
      for (const [pattern, label] of SINKS) {
        if (!pattern.test(code)) continue;
        const context = `${lines[i - 2] ?? ""}\n${lines[i - 1] ?? ""}\n${line}`;
        if (OK.test(context)) continue;
        findings.push({
          check: "html-sinks",
          file: rel(root, file),
          line: i + 1,
          message: `${label}: build DOM nodes or sanitized JSON instead, or justify with "// html-sink-ok: reason".`,
          severity: "error",
        });
      }
    });
  }
  return findings;
}
