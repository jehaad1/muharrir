import { FUNCTIONS } from "./functions.ts";
import type { Node } from "./parser.ts";
import {
  type Env,
  equal,
  Fail,
  isDate,
  MAX_TEXT,
  num,
  text,
  truthy,
  typeName,
  type Val,
} from "./value.ts";

const DAY = 86_400_000;
const LAZY: readonly string[] = ["if", "ifs", "and", "or", "prop"];

/** Is `name` a function the language knows (including the lazy ones)? */
export const isKnownFunction = (name: string): boolean => name in FUNCTIONS || LAZY.includes(name);

function compare(a: Val, b: Val, pos: number): number {
  if (isDate(a) && isDate(b)) return a.date - b.date;
  if (typeof a === "string" && typeof b === "string")
    return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
  const numeric = (v: Val): boolean => typeof v === "number" || v === null;
  if (numeric(a) && numeric(b)) return num(a, "comparison", pos) - num(b, "comparison", pos);
  throw new Fail("#TYPE", `Cannot compare ${typeName(a)} with ${typeName(b)}.`, pos);
}

function binary(op: string, a: Val, b: Val, env: Env, pos: number): Val {
  switch (op) {
    case "==":
      return equal(a, b);
    case "!=":
      return !equal(a, b);
    case "<":
      return compare(a, b, pos) < 0;
    case "<=":
      return compare(a, b, pos) <= 0;
    case ">":
      return compare(a, b, pos) > 0;
    case ">=":
      return compare(a, b, pos) >= 0;
    case "+": {
      if (typeof a === "string" || typeof b === "string") {
        const out = text(a, env.locale) + text(b, env.locale);
        if (out.length > MAX_TEXT) throw new Fail("#LIMIT", "Text became too long.", pos);
        return out;
      }
      if (isDate(a) && !isDate(b)) return { date: a.date + num(b, "+", pos) * DAY };
      if (isDate(b) && !isDate(a)) return { date: b.date + num(a, "+", pos) * DAY };
      return num(a, "+", pos) + num(b, "+", pos);
    }
    case "-": {
      if (isDate(a) && isDate(b)) return (a.date - b.date) / DAY;
      if (isDate(a)) return { date: a.date - num(b, "−", pos) * DAY };
      return num(a, "−", pos) - num(b, "−", pos);
    }
    case "*":
      return num(a, "×", pos) * num(b, "×", pos);
    case "/":
    case "%": {
      const d = num(b, op, pos);
      if (d === 0) throw new Fail("#DIV/0", "Division by zero.", pos);
      return op === "/" ? num(a, op, pos) / d : num(a, op, pos) % d;
    }
    case "^": {
      const r = num(a, "^", pos) ** num(b, "^", pos);
      if (!Number.isFinite(r)) throw new Fail("#NUM", "The result is not a finite number.", pos);
      return r;
    }
    default:
      throw new Fail("#ERR", `Unknown operator ${op}.`, pos);
  }
}

/**
 * Evaluate an AST. Throws only {@link Fail} (turned into a cell value by the caller); every node costs one step,
 * so a pathological formula ends in `#LIMIT` instead of hanging the UI.
 */
export function evaluate(node: Node, env: Env): Val {
  if (--env.steps < 0)
    throw new Fail("#LIMIT", "The formula is too expensive to compute.", node.pos);
  switch (node.k) {
    case "num":
    case "str":
    case "bool":
      return node.v;
    case "unary": {
      const v = evaluate(node.arg, env);
      return node.op === "-" ? -num(v, "−", node.pos) : !truthy(v);
    }
    case "cond":
      return truthy(evaluate(node.test, env)) ? evaluate(node.then, env) : evaluate(node.else, env);
    case "binary": {
      if (node.op === "&&") {
        const l = evaluate(node.l, env);
        return truthy(l) ? truthy(evaluate(node.r, env)) : false;
      }
      if (node.op === "||") {
        const l = evaluate(node.l, env);
        return truthy(l) ? true : truthy(evaluate(node.r, env));
      }
      return binary(node.op, evaluate(node.l, env), evaluate(node.r, env), env, node.pos);
    }
    case "call":
      return call(node, env);
  }
}

function call(node: Extract<Node, { k: "call" }>, env: Env): Val {
  const { name, args } = node;
  const arity = (min: number, max: number): void => {
    if (args.length < min || args.length > max)
      throw new Fail(
        "#ERR",
        `${name}() takes ${min === max ? min : `${min}–${max}`} argument(s), got ${args.length}.`,
        node.pos,
      );
  };
  switch (name) {
    case "prop": {
      arity(1, 1);
      const first = args[0];
      if (first?.k !== "str")
        throw new Fail("#ERR", 'prop() needs a field name in quotes: prop("Price").', node.pos);
      return env.prop(first.v);
    }
    case "if": {
      arity(3, 3);
      return truthy(evaluate(args[0] as Node, env))
        ? evaluate(args[1] as Node, env)
        : evaluate(args[2] as Node, env); // as-ok: arity checked
    }
    case "ifs": {
      arity(2, 100);
      for (let i = 0; i + 1 < args.length; i += 2)
        if (truthy(evaluate(args[i] as Node, env))) return evaluate(args[i + 1] as Node, env); // as-ok: bounds checked
      return args.length % 2 === 1 ? evaluate(args[args.length - 1] as Node, env) : null; // as-ok: odd length
    }
    case "and":
    case "or": {
      arity(1, 100);
      for (const a of args) if (truthy(evaluate(a, env)) === (name === "or")) return name === "or";
      return name === "and";
    }
    default: {
      const fn = FUNCTIONS[name];
      if (!fn) throw new Fail("#NAME", `Unknown function ${name}().`, node.pos);
      arity(fn.min, fn.max);
      const values = args.map((a) => evaluate(a, env));
      try {
        return fn.run(values, env);
      } catch (e) {
        if (e instanceof Fail && e.pos === 0) throw new Fail(e.code, e.message, node.pos);
        throw e;
      }
    }
  }
}
