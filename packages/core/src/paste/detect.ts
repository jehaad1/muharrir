import { isAllowedUrl } from "../schema/url-policy.ts";

/** Distinct Markdown signals in `text` (headings, fences, lists, quotes, links, emphasis, code, tables, rules). */
export function markdownSignals(text: string): ReadonlySet<string> {
  const found = new Set<string>();
  const checks: readonly (readonly [string, RegExp])[] = [
    ["heading", /^ {0,3}#{1,6}[ \t]+\S/m],
    ["fence", /^ {0,3}(```|~~~)/m],
    ["bullet", /^ {0,3}[-*+][ \t]+\S/m],
    ["ordered", /^ {0,3}\d{1,9}[.)][ \t]+\S/m],
    ["task", /^ {0,3}[-*+][ \t]+\[[ xX]\][ \t]/m],
    ["quote", /^ {0,3}>[ \t]?\S/m],
    ["link", /\[[^\]\n]+\]\((?:https?:|mailto:|\/|#)[^)\s]*\)/],
    ["strong", /(\*\*|__)(?=\S)[^\n]+?\S\1/],
    ["code", /`[^`\n]+`/],
    ["table", /^\s*\|.+\|\s*\n\s*\|?\s*:?-{3,}:?\s*\|/m],
    ["rule", /^ {0,3}([-*_])([ \t]*\1){2,}[ \t]*$/m],
    ["math", /\$\$[\s\S]+?\$\$/],
    ["alert", /^>[ \t]*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/im],
  ];
  for (const [name, re] of checks) if (re.test(text)) found.add(name);
  return found;
}

/** Heuristic (docs/internals/edge-cases.md §10 stage 4): Markdown when at least two distinct signals are present. */
export function looksLikeMarkdown(text: string): boolean {
  if (text.length > 2_000_000) return false; // pathological: never scan megabytes with regexes
  return markdownSignals(text).size >= 2;
}

/** True when `text` is a tab-separated table: ≥ 2 non-empty lines, each with the same number (≥ 1) of tabs. */
export function looksLikeTsv(text: string): boolean {
  const lines = text.replace(/\r\n?/g, "\n").replace(/\n+$/, "").split("\n");
  if (lines.length < 2) return false;
  const first = (lines[0] ?? "").split("\t").length;
  return first >= 2 && lines.every((l) => l.split("\t").length === first);
}

/** Parse TSV into rows of cells (used by the table offer). */
export function parseTsv(text: string): string[][] {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/\n+$/, "")
    .split("\n")
    .map((l) => l.split("\t"));
}

const URL_LINE = /^\S+$/;

/** URLs when the whole text is one or more `http(s)`/`mailto` URLs (one per line or blank-separated). */
export function urlsOnly(text: string): string[] | null {
  const lines = text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l !== "");
  if (lines.length === 0 || lines.length > 200) return null;
  for (const l of lines) {
    if (!URL_LINE.test(l) || !/^(https?:\/\/|mailto:)/i.test(l) || !isAllowedUrl(l)) return null;
  }
  return lines;
}

/** Normalize line endings and strip a BOM; NBSP is handled by the HTML cleaner (it must survive in code). */
export function normalizeText(text: string): string {
  return text.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
}

/** Escape text for HTML. */
export function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/**
 * Plain text → HTML (docs/internals/edge-cases.md EC-PST-08): a blank line starts a paragraph; a single newline is a hard break
 * (`break`) or a paragraph (`paragraph`). Tabs and runs of spaces survive (`white-space: pre-wrap` is the
 * editor's own rule, so no entity games are needed).
 */
export function textToHtml(text: string, lineBreaks: "break" | "paragraph"): string {
  const blocks = normalizeText(text).split(/\n{2,}/);
  const out: string[] = [];
  for (const block of blocks) {
    const trimmed = block.replace(/^\n+|\n+$/g, "");
    if (trimmed === "") continue;
    if (lineBreaks === "paragraph") {
      for (const line of trimmed.split("\n")) out.push(`<p>${escapeHtml(line)}</p>`);
    } else out.push(`<p>${trimmed.split("\n").map(escapeHtml).join("<br>")}</p>`);
  }
  return out.join("");
}
