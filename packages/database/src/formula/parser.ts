import { type FormulaSyntaxError, type Token, tokenize } from "./lexer.ts";

interface Span {
  readonly pos: number;
  readonly end: number;
}

/** Typed AST of a formula (positions index the source for error spans and rename rewrites). */
export type Node = Span &
  (
    | { readonly k: "num"; readonly v: number }
    | { readonly k: "str"; readonly v: string }
    | { readonly k: "bool"; readonly v: boolean }
    | { readonly k: "unary"; readonly op: "-" | "!"; readonly arg: Node }
    | { readonly k: "binary"; readonly op: string; readonly l: Node; readonly r: Node }
    | { readonly k: "cond"; readonly test: Node; readonly then: Node; readonly else: Node }
    | { readonly k: "call"; readonly name: string; readonly args: readonly Node[] }
  );

/** Result of {@link parseFormula}. */
export type ParseResult =
  | { readonly ok: true; readonly ast: Node }
  | { readonly ok: false; readonly error: FormulaSyntaxError };

/** Nesting and size limits: no recursion bombs (docs/internals/database.md §5). */
export const MAX_DEPTH = 64;
/** Maximum AST nodes. */
export const MAX_NODES = 600;

/** Binary operator precedence (higher binds tighter); `^` is right-associative. */
const PREC: Readonly<Record<string, number>> = {
  "||": 1,
  "&&": 2,
  "==": 3,
  "!=": 3,
  "<": 4,
  "<=": 4,
  ">": 4,
  ">=": 4,
  "+": 5,
  "-": 5,
  "*": 6,
  "/": 6,
  "%": 6,
  "^": 8,
};

class Stop extends Error {
  readonly error: FormulaSyntaxError;
  constructor(error: FormulaSyntaxError) {
    super(error.message);
    this.error = error;
  }
}

/**
 * Parse a formula with a Pratt parser. Never throws: syntax problems come back as `{ ok: false, error }` with the
 * character offset, so the editor can underline the exact node.
 *
 * @example
 * parseFormula('prop("Price") * 2')
 * @since 1.0.0
 */
export function parseFormula(source: string): ParseResult {
  const lexed = tokenize(source);
  if ("error" in lexed) return { ok: false, error: lexed.error };
  const tokens = lexed.tokens;
  let at = 0;
  let nodes = 0;
  const peek = (): Token => tokens[at] ?? (tokens[tokens.length - 1] as Token); // as-ok: eof token always present
  const next = (): Token => {
    const t = peek();
    at++;
    return t;
  };
  const fail = (message: string, pos: number): never => {
    throw new Stop({ message, pos });
  };
  const isOp = (v: string): boolean => peek().t === "op" && peek().v === v;
  const expect = (v: string): Token => (isOp(v) ? next() : fail(`Expected "${v}".`, peek().pos));
  const count = (pos: number): void => {
    if (++nodes > MAX_NODES) fail(`Formula is too large (more than ${MAX_NODES} parts).`, pos);
  };

  const primary = (depth: number): Node => {
    const t = next();
    count(t.pos);
    if (t.t === "num") return { k: "num", v: t.n, pos: t.pos, end: t.end };
    if (t.t === "str") return { k: "str", v: t.v, pos: t.pos, end: t.end };
    if (t.t === "op" && t.v === "(") {
      const inner = expr(0, depth + 1);
      expect(")");
      return inner;
    }
    if (t.t === "id") {
      if (t.v === "true" || t.v === "false")
        return { k: "bool", v: t.v === "true", pos: t.pos, end: t.end };
      if (!isOp("("))
        return fail(
          `"${t.v}" is not a value. Use prop("${t.v}") for a field, or put text in quotes.`,
          t.pos,
        );
      next();
      const args: Node[] = [];
      if (!isOp(")")) {
        do args.push(expr(0, depth + 1));
        while (isOp(",") && next());
      }
      const close = expect(")");
      return { k: "call", name: t.v, args, pos: t.pos, end: close.end };
    }
    return fail(t.t === "eof" ? "The formula ends too early." : `Unexpected "${t.v}".`, t.pos);
  };

  const unary = (depth: number): Node => {
    if (depth > MAX_DEPTH) fail("Formula is nested too deeply.", peek().pos);
    const t = peek();
    if (t.t === "op" && (t.v === "-" || t.v === "!")) {
      next();
      count(t.pos);
      const arg = unary(depth + 1);
      return { k: "unary", op: t.v, arg, pos: t.pos, end: arg.end };
    }
    return primary(depth);
  };

  const expr = (minPrec: number, depth: number): Node => {
    if (depth > MAX_DEPTH) fail("Formula is nested too deeply.", peek().pos);
    let left = unary(depth);
    for (;;) {
      const t = peek();
      if (t.t !== "op") break;
      if (t.v === "?" && minPrec === 0) {
        next();
        count(t.pos);
        const then = expr(0, depth + 1);
        expect(":");
        const other = expr(0, depth + 1);
        left = { k: "cond", test: left, then, else: other, pos: left.pos, end: other.end };
        continue;
      }
      const prec = PREC[t.v];
      if (prec === undefined || prec < minPrec || prec === 0) break;
      next();
      count(t.pos);
      const right = expr(t.v === "^" ? prec : prec + 1, depth + 1);
      left = { k: "binary", op: t.v, l: left, r: right, pos: left.pos, end: right.end };
    }
    return left;
  };

  try {
    if (peek().t === "eof")
      return { ok: false, error: { message: "The formula is empty.", pos: 0 } };
    const ast = expr(0, 0);
    if (peek().t !== "eof") fail(`Unexpected "${peek().v}".`, peek().pos);
    return { ok: true, ast };
  } catch (e) {
    if (e instanceof Stop) return { ok: false, error: e.error };
    throw e;
  }
}

/** A `prop("Name")` reference with the span of its string literal (for rename rewrites). */
export interface FieldRef {
  readonly name: string;
  readonly pos: number;
  readonly end: number;
}

/** Every `prop("…")` in an AST, in source order. */
export function collectRefs(node: Node, out: FieldRef[] = []): FieldRef[] {
  switch (node.k) {
    case "call": {
      const first = node.args[0];
      if (node.name === "prop" && first?.k === "str")
        out.push({ name: first.v, pos: first.pos, end: first.end });
      for (const a of node.args) collectRefs(a, out);
      break;
    }
    case "unary":
      collectRefs(node.arg, out);
      break;
    case "binary":
      collectRefs(node.l, out);
      collectRefs(node.r, out);
      break;
    case "cond":
      collectRefs(node.test, out);
      collectRefs(node.then, out);
      collectRefs(node.else, out);
      break;
    default:
      break;
  }
  return out;
}
