import type { JSONObject } from "../internal/json.ts";

const MAX_DEPTH = 128;

/** JSON with every mark of type `name` removed (marks left empty disappear). Pure; the input is not mutated. */
export function withoutMarks(value: unknown, name: string, depth = 0): unknown {
  if (depth > MAX_DEPTH) return null;
  if (Array.isArray(value)) return value.map((v) => withoutMarks(v, name, depth + 1));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (k === "marks" && Array.isArray(v)) {
        const kept = v.filter((m) => (m as { type?: unknown } | null)?.type !== name);
        if (kept.length > 0) out[k] = kept;
      } else out[k] = withoutMarks(v, name, depth + 1);
    }
    return out;
  }
  return value;
}

/**
 * JSON whose `blob:` sources are gone: such an address only lives in the tab that made it, so an export never carries
 * one (EC-LSS-14). Returns the input itself when there is none.
 */
export function withoutBlobUrls(value: JSONObject): JSONObject {
  let found = false;
  const text = JSON.stringify(value, (key, v: unknown) => {
    if (key !== "src" || !isBlobUrl(v)) return v;
    found = true;
    return null;
  });
  return found ? (JSON.parse(text) as JSONObject) : value; // as-ok: the same JSON, a `src` became null
}

/** Is this the address of bytes held by one tab? */
export const isBlobUrl = (v: unknown): boolean => typeof v === "string" && /^blob:/i.test(v);
