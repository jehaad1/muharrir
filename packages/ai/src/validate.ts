import type { JSONSchema } from "./protocol.ts";

type Schema = Readonly<Record<string, unknown>>;

const typeOf = (v: unknown): string =>
  v === null ? "null" : Array.isArray(v) ? "array" : Number.isInteger(v) ? "integer" : typeof v;

const matches = (schemaType: unknown, v: unknown): boolean => {
  const t = typeOf(v);
  return schemaType === t || (schemaType === "number" && t === "integer");
};

/**
 * Validate `value` against the JSON-Schema subset Muharrir ships to models (`type`, `const`, `enum`, `required`,
 * `properties`, `additionalProperties:false`, `items`, `minItems`, `minLength`, `pattern`, `oneOf`). Returns readable
 * problems (empty = valid): they go back to the model as data, so it can fix the call and retry.
 */
export function validateArgs(schema: JSONSchema, value: unknown, path = "$", depth = 0): string[] {
  const s = schema as Schema; // as-ok: JSONSchema is a JSON object
  if (depth > 32) return [`${path}: too deeply nested`];
  const problems: string[] = [];
  if ("const" in s && s["const"] !== value)
    return [`${path}: must be ${JSON.stringify(s["const"])}`];
  if (Array.isArray(s["enum"]) && !s["enum"].includes(value))
    return [`${path}: must be one of ${JSON.stringify(s["enum"])}`];
  if (Array.isArray(s["oneOf"])) {
    const passing = s["oneOf"].filter(
      (alt) => validateArgs(alt as JSONSchema, value, path, depth + 1).length === 0,
    ); // as-ok: schema JSON
    if (passing.length !== 1)
      return [`${path}: must match exactly one of the allowed shapes (matched ${passing.length})`];
  }
  if (typeof s["type"] === "string" && !matches(s["type"], value))
    return [`${path}: expected ${String(s["type"])}, got ${typeOf(value)}`];
  if (typeof value === "string") {
    if (typeof s["minLength"] === "number" && value.length < s["minLength"])
      problems.push(`${path}: too short`);
    if (typeof s["pattern"] === "string" && !new RegExp(s["pattern"]).test(value))
      problems.push(`${path}: does not match ${s["pattern"]}`);
  }
  if (Array.isArray(value)) {
    if (typeof s["minItems"] === "number" && value.length < s["minItems"])
      problems.push(`${path}: needs at least ${s["minItems"]} items`);
    const items = s["items"];
    if (items && typeof items === "object")
      for (const [i, item] of value.entries())
        problems.push(...validateArgs(items as JSONSchema, item, `${path}[${i}]`, depth + 1)); // as-ok: schema JSON
  }
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const obj = value as Record<string, unknown>; // as-ok: checked to be a plain object
    const props = (s["properties"] ?? {}) as Record<string, JSONSchema>; // as-ok: schema JSON
    for (const key of (Array.isArray(s["required"]) ? s["required"] : []) as string[]) // as-ok: schema JSON
      if (!(key in obj)) problems.push(`${path}.${key}: required`);
    for (const [key, v] of Object.entries(obj)) {
      const sub = props[key];
      if (sub) problems.push(...validateArgs(sub, v, `${path}.${key}`, depth + 1));
      else if (s["additionalProperties"] === false) problems.push(`${path}.${key}: not allowed`);
    }
  }
  return problems;
}
