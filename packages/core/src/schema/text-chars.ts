/** Result of {@link stripUnrepresentable}. */
export interface StrippedText {
  readonly text: string;
  /** Number of UTF-16 code units removed (0 ⇒ the input is returned untouched). */
  readonly removed: number;
}

/**
 * Remove what cannot be represented safely in JSON/HTML/XML (EC-LSS-10): lone surrogates (they turn into U+FFFD
 * when encoded as UTF-8, silently corrupting the text) and C0 controls/DEL other than tab, line feed and carriage
 * return (NUL and friends are invalid in HTML and XML). Everything else — bidi controls, ZWJ/ZWNJ, variation
 * selectors, BOM, NBSP, non-BMP characters, combining marks — is preserved exactly (EC-LSS-09).
 *
 * @example
 * stripUnrepresentable("a\u0000b").text; // "ab"
 * @since 1.0.0
 */
export function stripUnrepresentable(text: string): StrippedText {
  let out = "";
  let last = 0;
  let removed = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    let bad = false;
    if (c < 0x20) bad = c !== 0x09 && c !== 0x0a && c !== 0x0d;
    else if (c === 0x7f) bad = true;
    else if (c >= 0xd800 && c <= 0xdbff) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff)
        i++; // a valid pair: keep both units
      else bad = true;
    } else if (c >= 0xdc00 && c <= 0xdfff) bad = true; // low surrogate without a high one
    if (!bad) continue;
    out += text.slice(last, i);
    last = i + 1;
    removed++;
  }
  if (removed === 0) return { text, removed };
  return { text: out + text.slice(last), removed };
}
