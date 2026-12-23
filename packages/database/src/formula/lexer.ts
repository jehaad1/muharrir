/** A lexical token of the formula language. */
export interface Token {
  readonly t: "num" | "str" | "id" | "op" | "eof";
  readonly v: string;
  readonly n: number;
  readonly pos: number;
  readonly end: number;
}

/** Where and why a formula failed to parse (shown in the formula editor under the exact span). */
export interface FormulaSyntaxError {
  readonly message: string;
  readonly pos: number;
}

/** Source limit: formulas are cell-sized, not programs. */
export const MAX_FORMULA_LENGTH = 2000;

const OPS3 = ["==", "!=", "<=", ">=", "&&", "||"] as const;
const OPS1 = "()+-*/%^<>!?:,";
const ESCAPES: Readonly<Record<string, string>> = {
  n: "\n",
  t: "\t",
  r: "\r",
  '"': '"',
  "'": "'",
  "\\": "\\",
};

/** Split a formula into tokens, or report the first lexical error. Identifiers are Unicode letters/digits/underscore. */
export function tokenize(
  src: string,
): { readonly tokens: readonly Token[] } | { readonly error: FormulaSyntaxError } {
  if (src.length > MAX_FORMULA_LENGTH)
    return {
      error: {
        message: `Formula is longer than ${MAX_FORMULA_LENGTH} characters.`,
        pos: MAX_FORMULA_LENGTH,
      },
    };
  const tokens: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src.charAt(i);
    if (/\s/u.test(c)) {
      i++;
      continue;
    }
    const start = i;
    if (/[0-9]/.test(c) || (c === "." && /[0-9]/.test(src.charAt(i + 1)))) {
      const m = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(src.slice(i));
      const text = m?.[0] ?? c;
      i += text.length;
      tokens.push({ t: "num", v: text, n: Number(text), pos: start, end: i });
      continue;
    }
    if (c === '"' || c === "'") {
      let out = "";
      i++;
      let closed = false;
      while (i < src.length) {
        const ch = src.charAt(i);
        if (ch === c) {
          closed = true;
          i++;
          break;
        }
        if (ch === "\\") {
          const next = src.charAt(i + 1);
          out += ESCAPES[next] ?? next;
          i += 2;
          continue;
        }
        out += ch;
        i++;
      }
      if (!closed) return { error: { message: "Text is missing its closing quote.", pos: start } };
      tokens.push({ t: "str", v: out, n: 0, pos: start, end: i });
      continue;
    }
    const id = /^[\p{L}_][\p{L}\p{N}_]*/u.exec(src.slice(i));
    if (id) {
      i += id[0].length;
      tokens.push({ t: "id", v: id[0], n: 0, pos: start, end: i });
      continue;
    }
    const two = src.slice(i, i + 2);
    if ((OPS3 as readonly string[]).includes(two)) {
      i += 2;
      tokens.push({ t: "op", v: two, n: 0, pos: start, end: i });
      continue;
    }
    if (OPS1.includes(c)) {
      i++;
      tokens.push({ t: "op", v: c, n: 0, pos: start, end: i });
      continue;
    }
    return {
      error: {
        message: c === "=" ? "Use == to compare." : `Unexpected character "${c}".`,
        pos: start,
      },
    };
  }
  tokens.push({ t: "eof", v: "", n: 0, pos: src.length, end: src.length });
  return { tokens };
}
