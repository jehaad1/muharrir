/** One link found in plain text: `[start, end)` offsets and the `href` to store. */
export interface FoundLink {
  readonly start: number;
  readonly end: number;
  readonly href: string;
}

// Letters/digits of any script (IDN and RTL hosts), plus the hyphen.
const LABEL = String.raw`[\p{L}\p{N}\p{M}_-]+`;
const HOST = String.raw`(?:${LABEL}\.)+${LABEL}`;
const IPV4 = String.raw`(?:\d{1,3}\.){3}\d{1,3}`;
const AUTHORITY = String.raw`(?:${HOST}|localhost|${IPV4}|\[[0-9a-f:]+\])(?::\d{1,5})?`;
const REST = String.raw`(?:[/?#][^\s<>"“”]*)?`;
// scheme URLs · www. hosts · bare localhost/IPv4 with a port · e-mail addresses
const FIND = new RegExp(
  [
    String.raw`\b(?:https?|ftp):\/\/(?:[^\s/@<>"]+@)?${AUTHORITY}${REST}`,
    String.raw`\bwww\.${HOST}(?::\d{1,5})?${REST}`,
    String.raw`(?<![\w@.])(?:localhost|${IPV4}):\d{1,5}${REST}`,
    String.raw`(?<![\w.+-])[\p{L}\p{N}_+-]+(?:\.[\p{L}\p{N}_+-]+)*@${HOST}`,
  ].join("|"),
  "giu",
);
// module-state-ok: immutable lookup set, never mutated
const TRAILING = new Set([
  ".",
  ",",
  ";",
  ":",
  "!",
  "?",
  "'",
  '"',
  "،",
  "؛",
  "؟",
  "۔",
  "…",
  "”",
  "’",
]);
const PAIRS: Readonly<Record<string, string>> = { ")": "(", "]": "[", "}": "{", ">": "<" };

/** Drop sentence punctuation and unbalanced closing brackets from the end of a match (`(see https://a.b/x).` → `https://a.b/x`). */
function trim(text: string): string {
  let end = text.length;
  while (end > 0) {
    const last = text[end - 1] as string;
    if (TRAILING.has(last)) {
      end--;
      continue;
    }
    const open = PAIRS[last];
    if (open) {
      const body = text.slice(0, end);
      const opens = body.split(open).length - 1;
      const closes = body.split(last).length - 1;
      if (closes > opens) {
        end--;
        continue;
      }
    }
    break;
  }
  return text.slice(0, end);
}

/** The `href` stored for a matched string: `www.` gets `https://`, addresses get `mailto:`, `localhost:3000` gets `http://`. */
function hrefOf(text: string): string {
  if (/^(?:https?|ftp):\/\//i.test(text)) return text;
  if (/^www\./i.test(text)) return `https://${text}`;
  if (text.includes("@") && !text.includes("/")) return `mailto:${text}`;
  return `http://${text}`;
}

/**
 * Find the links in `text` (EC-LNK-01): scheme URLs, `www.` hosts, `localhost`/IPv4 with a port, e-mail addresses, with
 * IDN and right-to-left hosts. Trailing punctuation (`.,;:!?` and Arabic marks) and unbalanced closing brackets are not
 * part of the link; balanced parentheses (Wikipedia URLs) are kept. Pure and DOM-free.
 *
 * @example
 * findLinks("see (https://a.b/x_(y)). ok"); // [{ start: 5, end: 24, href: "https://a.b/x_(y)" }]
 * @since 1.0.0
 */
export function findLinks(text: string): FoundLink[] {
  const out: FoundLink[] = [];
  for (const m of text.matchAll(FIND)) {
    const kept = trim(m[0]);
    if (kept.length < 4) continue;
    out.push({ start: m.index, end: m.index + kept.length, href: hrefOf(kept) });
  }
  return out;
}
