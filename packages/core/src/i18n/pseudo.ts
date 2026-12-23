import type { LocaleDefinition, MessageTree } from "./types.ts";

// module-state-ok: immutable lookup of accented look-alikes
const ACCENTS: Readonly<Record<string, string>> = {
  a: "á",
  b: "ƀ",
  c: "ç",
  d: "ď",
  e: "é",
  f: "ƒ",
  g: "ĝ",
  h: "ĥ",
  i: "í",
  j: "ĵ",
  k: "ķ",
  l: "ł",
  m: "ɱ",
  n: "ñ",
  o: "ó",
  p: "ƥ",
  q: "ɋ",
  r: "ř",
  s: "š",
  t: "ť",
  u: "ú",
  v: "ṽ",
  w: "ŵ",
  x: "ẋ",
  y: "ý",
  z: "ž",
  A: "Á",
  B: "Ɓ",
  C: "Ç",
  D: "Ď",
  E: "É",
  F: "Ƒ",
  G: "Ĝ",
  H: "Ĥ",
  I: "Í",
  J: "Ĵ",
  K: "Ķ",
  L: "Ł",
  M: "Ṁ",
  N: "Ñ",
  O: "Ó",
  P: "Ƥ",
  Q: "Ɋ",
  R: "Ř",
  S: "Š",
  T: "Ť",
  U: "Ú",
  V: "Ṽ",
  W: "Ŵ",
  X: "Ẍ",
  Y: "Ý",
  Z: "Ž",
};

/** Accent the letters of the TEXT parts of a message; `{param}` names and plural selectors stay untouched. */
function pseudoText(message: string): string {
  let out = "";
  let depth = 0;
  for (const ch of message) {
    if (ch === "{") depth++;
    // Depth 1 is `{name}` or the head of a plural (`count, plural, one`), depth 3 a param inside a branch: verbatim. Depth 2 is a branch's text.
    out += ch === "{" || ch === "}" || depth === 1 || depth >= 3 ? ch : (ACCENTS[ch] ?? ch);
    if (ch === "}") depth--;
  }
  return out;
}

/**
 * A pseudo-locale of `base` for layout testing: letters accented (so untranslated or hard-coded strings stand out),
 * ~35 % longer (so truncation and overflow show up) and wrapped in `⟦ ⟧`; `{params}` and plural syntax are preserved,
 * so every message still formats. Use it as `locale` in screenshots and tests.
 *
 * @example
 * createEditor({ locale: pseudoLocale(LOCALES.en) })
 * @since 1.0.0
 */
export function pseudoLocale(base: LocaleDefinition, id = "en-XA"): LocaleDefinition {
  const messages: Record<string, string> = {};
  for (const [key, value] of Object.entries(base.messages)) {
    const text = pseudoText(value);
    const pad = "·".repeat(Math.ceil(value.replace(/\{[^}]*\}/g, "").length * 0.35));
    messages[key] = `⟦${text}${pad}⟧`;
  }
  return { id, dir: base.dir, messages: messages as MessageTree, status: "beta" };
}
