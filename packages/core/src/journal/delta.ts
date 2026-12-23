import type { JSONObject } from "../internal/json.ts";
import { isRecord } from "../internal/json.ts";
import { hashString } from "../stores/hash.ts";

/** The top-level blocks that changed since the previous snapshot (EC-STO-16). */
export interface Delta {
  /** The new order of the top-level block ids; omitted when unchanged. */
  readonly order?: readonly string[];
  /** Blocks added or changed (whole nodes). */
  readonly put: readonly JSONObject[];
  /** Ids of removed blocks. */
  readonly del: readonly string[];
  /** The document's own attributes when they changed. */
  readonly attrs?: JSONObject;
}

/** What the next delta is computed against: ids in order, one hash per block, the attributes' hash. */
export interface Shape {
  readonly order: readonly string[];
  readonly hashes: ReadonlyMap<string, string>;
  readonly attrs: string;
}

const idOf = (node: unknown): string | null => {
  if (!isRecord(node)) return null;
  const attrs = node["attrs"];
  const id = isRecord(attrs) ? attrs["id"] : undefined;
  return typeof id === "string" && id !== "" ? id : null;
};
const blocksOf = (doc: JSONObject): unknown[] =>
  Array.isArray(doc["content"]) ? (doc["content"] as unknown[]) : [];
const hashNode = (node: unknown): string => hashString(JSON.stringify(node));

/** The shape of a document, or `null` when a top-level block has no id (then deltas cannot be addressed). */
export function shapeOf(doc: JSONObject): Shape | null {
  const order: string[] = [];
  const hashes = new Map<string, string>();
  for (const block of blocksOf(doc)) {
    const id = idOf(block);
    if (id === null || hashes.has(id)) return null; // a missing or duplicate id: fall back to a snapshot
    order.push(id);
    hashes.set(id, hashNode(block));
  }
  return { order, hashes, attrs: hashNode(doc["attrs"] ?? null) };
}

/** `true` when a delta changes nothing. */
export const isEmptyDelta = (d: Delta): boolean =>
  d.put.length === 0 && d.del.length === 0 && d.order === undefined && d.attrs === undefined;

/** What changed between `prev` and `doc`, and the shape of `doc`; `null` when `doc` cannot be addressed by ids. */
export function diffDocument(prev: Shape, doc: JSONObject): { delta: Delta; shape: Shape } | null {
  const order: string[] = [];
  const hashes = new Map<string, string>();
  const put: JSONObject[] = [];
  for (const block of blocksOf(doc)) {
    const id = idOf(block);
    if (id === null || hashes.has(id)) return null;
    const hash = hashNode(block);
    order.push(id);
    hashes.set(id, hash);
    if (prev.hashes.get(id) !== hash) put.push(block as JSONObject); // as-ok: JSON of our own document
  }
  const del = prev.order.filter((id) => !hashes.has(id));
  const attrs = hashNode(doc["attrs"] ?? null);
  const sameOrder =
    order.length === prev.order.length && order.every((id, i) => id === prev.order[i]);
  const delta: Delta = {
    put,
    del,
    ...(sameOrder ? {} : { order }),
    ...(attrs === prev.attrs
      ? {}
      : { attrs: (isRecord(doc["attrs"]) ? doc["attrs"] : {}) as JSONObject }), // as-ok: JSON object
  };
  return { delta, shape: { order, hashes, attrs } };
}

/**
 * Apply a delta to the document it was computed against. Pure and deterministic: `applyDelta(a, diff(a, b)) ≡ b`
 * (the property the journal's replay relies on). Returns `null` when the delta does not fit (a block it expects to
 * keep is missing), which the journal treats as a torn tail.
 */
export function applyDelta(base: JSONObject, delta: Delta): JSONObject | null {
  const byId = new Map<string, unknown>();
  for (const block of blocksOf(base)) {
    const id = idOf(block);
    if (id === null) return null;
    byId.set(id, block);
  }
  for (const id of delta.del) byId.delete(id);
  for (const block of delta.put) {
    const id = idOf(block);
    if (id === null) return null;
    byId.set(id, block);
  }
  const order = delta.order ?? blocksOf(base).map(idOf);
  const content: unknown[] = [];
  for (const id of order) {
    const block = id === null ? undefined : byId.get(id);
    if (block === undefined) return null;
    content.push(block);
  }
  if (delta.order === undefined && content.length !== byId.size) return null; // a put without an order change
  const attrs =
    delta.attrs ?? (isRecord(base["attrs"]) ? (base["attrs"] as JSONObject) : undefined);
  return { ...base, ...(attrs ? { attrs } : {}), content: content as JSONObject[] }; // as-ok: JSON blocks
}
