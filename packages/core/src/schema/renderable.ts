import { isRecord, type JSONObject, jsonEqual } from "../internal/json.ts";
import type { MarkType, NodeType } from "../kernel/index.ts";
import { DEFAULT_LIMITS } from "./limits.ts";
import { GENERIC, type NormalizeContext, normalizeDoc, type Sanitizers } from "./normalize.ts";

/**
 * Would {@link normalizeDoc} leave the types and the attributes of this node as they are? Allocates nothing for the
 * result: a document that was loaded before is only read.
 */
function isClean(raw: unknown, ctx: NormalizeContext, depth: number): boolean {
  if (!isRecord(raw)) return false;
  const { type: name, text, marks, content } = raw;
  if (name === "text") {
    if (typeof text !== "string" || text === "") return false;
    return (
      marks === undefined ||
      (Array.isArray(marks) &&
        marks.every(
          (m: unknown) => isRecord(m) && cleanType(m, ctx.schema.marks, ctx.sanitizers.marks),
        ))
    );
  }
  return (
    cleanType(raw, ctx.schema.nodes, ctx.sanitizers.nodes) &&
    (content == null ||
      (Array.isArray(content) &&
        depth <= (ctx.limits ?? DEFAULT_LIMITS).maxDepth &&
        content.every((c: unknown) => isClean(c, ctx, depth + 1))))
  );
}

function cleanType(
  raw: Readonly<Record<string, unknown>>,
  types: Readonly<Record<string, NodeType | MarkType>>,
  sanitizers: Sanitizers["nodes"] | Sanitizers["marks"],
): boolean {
  const name = raw["type"];
  if (typeof name !== "string" || !Object.hasOwn(types, name)) return false;
  const attrs = raw["attrs"];
  if (!isRecord(attrs)) return true; // every attribute has its default
  const specs = types[name]?.spec.attrs ?? {};
  const kept: Record<string, unknown> = {};
  for (const key of Object.keys(attrs)) {
    if (!Object.hasOwn(specs, key)) continue; // never reaches the node
    const value = attrs[key];
    const generic = Object.hasOwn(GENERIC, key) ? GENERIC[key] : undefined;
    if (value != null && generic && generic(value) !== value) return false;
    kept[key] = value;
  }
  const sanitizer = sanitizers.get(name);
  if (!sanitizer) return true;
  const cleaned = sanitizer(kept);
  return (
    cleaned !== null &&
    Object.keys(kept).every(
      (k) => kept[k] == null || Object.is(kept[k], cleaned[k]) || jsonEqual(kept[k], cleaned[k]),
    )
  );
}

/**
 * JSON that is safe to render, for documents that may never have been loaded: the input itself when nothing in it has
 * to change, otherwise what loading it gives (unknown nodes leave their text, attributes are checked), without new ids.
 */
export function renderable(json: JSONObject, ctx: NormalizeContext): JSONObject {
  if (isClean(json, ctx, 0)) return json;
  const doc = json["type"] === "doc" ? json : { type: "doc", content: [json] };
  const { newId: _, ...rest } = ctx;
  // Rendering never cuts a long document short.
  const limits = { ...(ctx.limits ?? DEFAULT_LIMITS), maxBlocks: Number.POSITIVE_INFINITY };
  return normalizeDoc(doc, { ...rest, limits }).json;
}
