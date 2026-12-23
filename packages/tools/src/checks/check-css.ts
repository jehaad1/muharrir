import { type Finding, listFiles, read, rel } from "../finding.ts";

const PHYSICAL =
  /(^|[\s;{])(left|right|margin-left|margin-right|padding-left|padding-right|border-left|border-right|border-top-left-radius|border-top-right-radius|border-bottom-left-radius|border-bottom-right-radius)\s*:/;
const TEXT_ALIGN_PHYSICAL = /text-align\s*:\s*(left|right)\b/;
const FLOAT_PHYSICAL = /float\s*:\s*(left|right)\b/;
const COLOR_LITERAL = /#[0-9a-fA-F]{3,8}\b|\b(rgb|rgba|hsl|hsla|oklch|oklab)\(/;
const TOKEN_FILES = /(tokens|palette\.generated|themes[\\/].*)\.css$/;

/**
 * CSS guardrails for `packages/styles`: no `!important`, logical properties only, no literal
 * colors outside token files, no `content-visibility` on content, and every rule inside `@layer muharrir.*`.
 */
export function checkCss(root: string): Finding[] {
  const findings: Finding[] = [];
  const files = listFiles(root, /\.css$/).filter((f) => /packages[\\/]styles[\\/]src/.test(f));
  for (const file of files) {
    const text = read(file);
    const lines = text.split("\n");
    const isToken = TOKEN_FILES.test(file);
    let depth = 0;
    let insideLayer = 0;
    lines.forEach((raw, i) => {
      const line = raw.replace(/\/\*.*?\*\//g, "");
      const allowed = /muharrir-allow:/.test(raw);
      const add = (message: string) =>
        findings.push({
          check: "css",
          file: rel(root, file),
          line: i + 1,
          message,
          severity: "error",
        });
      if (/!important/.test(line)) add("`!important` is forbidden (use cascade layers).");
      if (!allowed) {
        if (PHYSICAL.test(line))
          add("Physical property: use logical properties (inline-start/end).");
        if (TEXT_ALIGN_PHYSICAL.test(line)) add("`text-align: left|right`: use start|end.");
        if (FLOAT_PHYSICAL.test(line)) add("`float: left|right`: use inline-start|inline-end.");
      }
      if (!isToken && COLOR_LITERAL.test(line) && !allowed)
        add("Literal color outside token files: use a --muharrir-* token.");
      if (/content-visibility\s*:\s*auto/.test(line))
        add(
          "`content-visibility: auto` is banned on editable content (the caret lands in the wrong place).",
        );
      if (/@layer\s+muharrir\.[\w.-]+\s*\{/.test(line)) insideLayer = depth + 1;
      for (const ch of line) {
        if (ch === "{") depth++;
        else if (ch === "}") {
          depth--;
          if (depth < insideLayer) insideLayer = 0;
        }
      }
      if (
        depth === 0 &&
        insideLayer === 0 &&
        /^[^@\s/}][^{;]*\{/.test(line.trim()) &&
        !/^@/.test(line.trim())
      ) {
        add("Rule outside `@layer muharrir.*`: wrap it in a cascade layer.");
      }
    });
  }
  return findings;
}
