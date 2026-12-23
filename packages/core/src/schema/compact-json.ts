import { isRecord, type JSONObject } from "../internal/json.ts";
import type { Schema } from "../kernel/index.ts";

/** Default attribute values per node/mark type, derived from the schema. */
export interface AttrDefaults {
  readonly nodes: ReadonlyMap<string, Readonly<Record<string, unknown>>>;
  readonly marks: ReadonlyMap<string, Readonly<Record<string, unknown>>>;
}

/** Read defaults from a schema (`default` of each attribute spec). */
export function attrDefaults(schema: Schema): AttrDefaults {
  const read = (
    specs: Readonly<Record<string, { spec: { attrs?: Record<string, { default?: unknown }> } }>>,
  ) => {
    const out = new Map<string, Record<string, unknown>>();
    for (const [name, type] of Object.entries(specs)) {
      const defaults: Record<string, unknown> = {};
      for (const [attr, spec] of Object.entries(type.spec.attrs ?? {}))
        defaults[attr] = spec.default ?? null;
      out.set(name, defaults);
    }
    return out;
  };
  return { nodes: read(schema.nodes), marks: read(schema.marks) };
}

function compactAttrs(
  attrs: unknown,
  defaults: Readonly<Record<string, unknown>> | undefined,
  keep: readonly string[] = [],
): JSONObject | null {
  if (!isRecord(attrs)) return null;
  const out: JSONObject = {};
  for (const [key, value] of Object.entries(attrs)) {
    if (keep.includes(key) || defaults === undefined || defaults[key] !== value)
      out[key] = value as never; // as-ok: JSON attrs
  }
  return Object.keys(out).length > 0 ? out : null;
}

/** Remove attributes equal to their defaults and empty `attrs` objects (`docs/internals/schema.md §3.2`). Pure; returns a new tree. */
export function compactJSON(node: JSONObject, defaults: AttrDefaults): JSONObject {
  const type = typeof node["type"] === "string" ? node["type"] : "";
  const out: JSONObject = { type };
  const attrs = compactAttrs(
    node["attrs"],
    defaults.nodes.get(type),
    type === "doc" ? ["schemaVersion"] : [],
  );
  if (attrs) out["attrs"] = attrs;
  if (typeof node["text"] === "string") out["text"] = node["text"];
  if (Array.isArray(node["marks"])) {
    out["marks"] = (node["marks"] as JSONObject[]).map((mark) => {
      const markType = typeof mark["type"] === "string" ? mark["type"] : "";
      const markAttrs = compactAttrs(mark["attrs"], defaults.marks.get(markType));
      return markAttrs ? { type: markType, attrs: markAttrs } : { type: markType };
    });
  }
  if (Array.isArray(node["content"])) {
    out["content"] = (node["content"] as JSONObject[]).map((child) => compactJSON(child, defaults));
  }
  return out;
}

/** Recursively sort object keys (deterministic output for hashing/diffing). */
export function sortKeys<T>(value: T): T {
  if (Array.isArray(value)) return value.map(sortKeys) as T; // as-ok: structural copy
  if (isRecord(value)) {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) out[key] = sortKeys(value[key]);
    return out as T; // as-ok: structural copy
  }
  return value;
}

/** Compact + sorted keys: the deterministic form used by hashes, tests and agents. */
export function canonicalize(node: JSONObject, defaults: AttrDefaults): JSONObject {
  return sortKeys(compactJSON(node, defaults));
}
