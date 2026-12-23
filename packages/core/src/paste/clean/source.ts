import type { PasteSource } from "../types.ts";

/** Which application produced this HTML (docs/internals/edge-cases.md §10). */
export function detectSource(html: string): PasteSource {
  const head = html.slice(0, 4000);
  if (/docs-internal-guid/i.test(html)) return "google-docs";
  if (/data-sheets-(value|root|formula)|google-sheets-html-origin/i.test(html)) return "sheets";
  if (/urn:schemas-microsoft-com:office:excel|ProgId["']?\s*content=["']?Excel/i.test(head))
    return "excel";
  if (/urn:schemas-microsoft-com:office|class=["']?Mso|mso-[a-z-]+:/i.test(html)) return "word";
  if (/notion-|class=["'][^"']*\bnotion\b/i.test(html)) return "notion";
  return /<(article|main|picture|figure)\b|srcset=|data-src=/i.test(html) ? "web" : "generic";
}
