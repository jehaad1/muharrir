import { asBlockId, type BlockId, isBlockId } from "../ids/generate.ts";
import { isRecord, type JSONObject } from "../internal/json.ts";
import { Fragment, type ProseNode, type Schema, type Transaction } from "../kernel/index.ts";
import type { BlockInput, BlockRef, Position } from "./types.ts";

/** One indexed block. */
export interface BlockEntry {
  readonly id: BlockId;
  readonly node: ProseNode;
  readonly pos: number;
  readonly depth: number;
  readonly parentId: BlockId | null;
  readonly index: number;
}

/** id → entry for a document. */
export type BlockIndex = ReadonlyMap<BlockId, BlockEntry>;

// module-state-ok: WeakMap memo keyed by immutable docs (no instance leakage, GC-friendly)
const cache = new WeakMap<ProseNode, BlockIndex>();

/** Index every node with a valid id (cached per immutable doc, O(n) once). */
export function indexOf(doc: ProseNode): BlockIndex {
  const hit = cache.get(doc);
  if (hit) return hit;
  const map = new Map<BlockId, BlockEntry>();
  const walk = (node: ProseNode, base: number, depth: number, parentId: BlockId | null): void => {
    node.forEach((child, offset, index) => {
      const pos = base + offset;
      const raw = child.attrs["id"];
      const id = typeof raw === "string" ? asBlockId(raw) : null;
      if (id) map.set(id, { id, node: child, pos, depth, parentId, index });
      if (!child.isLeaf && child.childCount > 0) walk(child, pos + 1, depth + 1, id ?? parentId);
    });
  };
  walk(doc, 0, 0, null);
  cache.set(doc, map);
  return map;
}

/** Read-only view of an entry. */
export function refOf(entry: BlockEntry): BlockRef {
  return {
    id: entry.id,
    type: entry.node.type.name,
    attrs: entry.node.attrs,
    depth: entry.depth,
    parentId: entry.parentId,
    index: entry.index,
    pos: entry.pos,
    text: entry.node.textContent,
    toJSON: () => entry.node.toJSON() as JSONObject,
  };
}

/** True when `entry` is inside `ancestor`. */
export function isDescendant(index: BlockIndex, entry: BlockEntry, ancestor: BlockId): boolean {
  let parent = entry.parentId;
  while (parent) {
    if (parent === ancestor) return true;
    parent = index.get(parent)?.parentId ?? null;
  }
  return false;
}

/** Replace every id in a JSON subtree with a fresh one (duplicates). */
function freshenIds(json: JSONObject, schema: Schema, newId: () => string): JSONObject {
  const type = typeof json["type"] === "string" ? schema.nodes[json["type"]] : undefined;
  const out: JSONObject = { ...json };
  if (type?.spec.attrs && "id" in type.spec.attrs) {
    out["attrs"] = {
      ...(isRecord(json["attrs"]) ? (json["attrs"] as JSONObject) : {}),
      id: newId(),
    };
  }
  if (Array.isArray(json["content"])) {
    out["content"] = (json["content"] as JSONObject[]).map((c) => freshenIds(c, schema, newId));
  }
  return out;
}

/** Collaborators of {@link createBlockOps}. */
export interface BlockOpsDeps {
  readonly schema: Schema;
  newId(): string;
  /** Normalize doc children (sanitize + repair). */
  normalizeChildren(children: readonly JSONObject[]): readonly JSONObject[];
  /** Sanitize one node's attributes (no parent context). */
  cleanAttrs(
    type: string,
    attrs: Readonly<Record<string, unknown>>,
  ): Record<string, unknown> | null;
}

/** Transaction-level block operations (compose several into ONE transaction). Each returns success. */
export interface BlockOps {
  resolve(tr: Transaction, at: Position): number | null;
  insert(tr: Transaction, inputs: readonly BlockInput[], at: Position): readonly BlockId[] | null;
  update(
    tr: Transaction,
    id: BlockId,
    patch: {
      attrs?: Readonly<Record<string, unknown>>;
      text?: string;
      content?: readonly JSONObject[];
    },
  ): boolean;
  turnInto(
    tr: Transaction,
    ids: readonly BlockId[],
    type: string,
    attrs?: Readonly<Record<string, unknown>>,
  ): boolean;
  move(tr: Transaction, ids: readonly BlockId[], to: Position): boolean;
  moveWrapped(
    tr: Transaction,
    ids: readonly BlockId[],
    to: Position,
    wrap: { readonly kind: "list" | "item"; readonly type: string },
  ): boolean;
  duplicate(tr: Transaction, ids: readonly BlockId[]): readonly BlockId[] | null;
  remove(tr: Transaction, ids: readonly BlockId[]): boolean;
}

/** Build the op set. */
export function createBlockOps(deps: BlockOpsDeps): BlockOps {
  const { schema } = deps;
  const entries = (tr: Transaction, ids: readonly BlockId[]): BlockEntry[] | null => {
    const idx = indexOf(tr.doc);
    const out: BlockEntry[] = [];
    for (const id of ids) {
      const e = idx.get(id);
      if (!e) return null;
      out.push(e);
    }
    return out;
  };
  const resolve = (tr: Transaction, at: Position): number | null => {
    const doc = tr.doc;
    const index = indexOf(doc);
    if ("before" in at) return index.get(at.before)?.pos ?? null;
    if ("after" in at) {
      const e = index.get(at.after);
      return e ? e.pos + e.node.nodeSize : null;
    }
    if ("startOf" in at) {
      if (at.startOf === "doc") return 0;
      const e = index.get(at.startOf);
      return e && !e.node.isLeaf ? e.pos + 1 : null;
    }
    if (at.endOf === "doc") return doc.content.size;
    const e = index.get(at.endOf);
    return e && !e.node.isLeaf ? e.pos + e.node.nodeSize - 1 : null;
  };
  const build = (inputs: readonly BlockInput[]): { nodes: ProseNode[]; ids: BlockId[] } => {
    const json: JSONObject[] = inputs.map((input) => {
      const spec = schema.nodes[input.type]?.spec.attrs;
      const attrs: JSONObject = { ...((input.attrs ?? {}) as JSONObject) };
      if (spec && "id" in spec && !isBlockId(attrs["id"])) attrs["id"] = deps.newId();
      const content: JSONObject[] | undefined = input.content
        ? [...input.content]
        : input.text
          ? [{ type: "text", text: input.text }]
          : undefined;
      return {
        type: input.type,
        ...(Object.keys(attrs).length > 0 ? { attrs } : {}),
        ...(content ? { content } : {}),
      };
    });
    const normalized = deps.normalizeChildren(json);
    const ids = normalized.flatMap((n) => {
      const id = isRecord(n["attrs"]) ? n["attrs"]["id"] : undefined;
      return typeof id === "string" && isBlockId(id) ? [id] : [];
    });
    return { nodes: normalized.map((n) => schema.nodeFromJSON(n)), ids };
  };
  const insertAt = (tr: Transaction, pos: number, nodes: readonly ProseNode[]): boolean => {
    const $pos = tr.doc.resolve(pos);
    const fragment = Fragment.from([...nodes]);
    if (!$pos.parent.canReplace($pos.index(), $pos.index(), fragment)) return false;
    tr.insert(pos, fragment);
    return true;
  };

  const updateAttrs = (
    tr: Transaction,
    e: BlockEntry,
    attrs: Readonly<Record<string, unknown>>,
  ): boolean => {
    const clean = deps.cleanAttrs(e.node.type.name, { ...e.node.attrs, ...attrs });
    if (!clean) return false;
    // Attribute-level steps (not a node-markup replace): minimal, collab-friendly (per-attribute LWW),
    // and the only shape the `checkOnly` guard accepts for task items.
    for (const [key, value] of Object.entries(clean)) {
      if (!Object.is(e.node.attrs[key], value)) tr.setNodeAttribute(e.pos, key, value);
    }
    return true;
  };
  const replaceInline = (
    tr: Transaction,
    e: BlockEntry,
    inline: JSONObject[],
    startSteps: number,
  ): boolean => {
    const first = deps.normalizeChildren([{ type: e.node.type.name, content: inline }])[0];
    const content =
      first && Array.isArray(first["content"]) ? (first["content"] as JSONObject[]) : [];
    const at = tr.mapping.slice(startSteps).map(e.pos);
    const node = tr.doc.nodeAt(at);
    if (!node) return false;
    tr.replaceWith(
      at + 1,
      at + node.nodeSize - 1,
      Fragment.fromArray(content.map((c) => schema.nodeFromJSON(c))),
    );
    return true;
  };

  /**
   * Remove the blocks that move. A list whose every item moves goes whole (deleting its last item would leave an empty
   * filler item behind), so a nested list that held only what moved disappears with it.
   */
  const removeMoving = (tr: Transaction, sorted: readonly BlockEntry[]): void => {
    const ranges: { from: number; to: number }[] = [];
    for (const e of sorted) {
      const $e = tr.doc.resolve(e.pos);
      const list = $e.parent;
      const all =
        /List$/.test(list.type.name) &&
        sorted.filter((o) => tr.doc.resolve(o.pos).parent === list).length === list.childCount;
      const range =
        all && $e.depth > 0
          ? { from: $e.before(), to: $e.after() }
          : { from: e.pos, to: e.pos + e.node.nodeSize };
      if (!ranges.some((r) => r.from === range.from && r.to === range.to)) ranges.push(range);
    }
    for (const r of ranges.sort((x, y) => y.from - x.from)) tr.delete(r.from, r.to);
  };

  return {
    resolve,
    insert(tr, inputs, at) {
      const pos = resolve(tr, at);
      if (pos === null || inputs.length === 0) return null;
      const { nodes, ids } = build(inputs);
      return insertAt(tr, pos, nodes) ? ids : null;
    },
    update(tr, id, patch) {
      const e = indexOf(tr.doc).get(id);
      if (!e) return false;
      const startSteps = tr.steps.length;
      if (patch.attrs && !updateAttrs(tr, e, { ...patch.attrs, id })) return false;
      if (patch.text !== undefined || patch.content) {
        const inline: JSONObject[] = patch.content
          ? [...patch.content]
          : patch.text
            ? [{ type: "text", text: patch.text }]
            : [];
        return replaceInline(tr, e, inline, startSteps);
      }
      return true;
    },
    turnInto(tr, ids, type, attrs) {
      const target = schema.nodes[type];
      const found = entries(tr, ids);
      if (!target || !found || found.some((e) => !target.validContent(e.node.content)))
        return false;
      for (const e of [...found].sort((a, b) => b.pos - a.pos)) {
        // Direction, alignment, color, … belong to the block, not to its type: what the new type knows is kept.
        const kept = Object.entries(e.node.attrs).filter(([key]) => target.spec.attrs?.[key]);
        tr.setNodeMarkup(e.pos, target, { ...Object.fromEntries(kept), ...attrs, id: e.id });
      }
      return true;
    },
    move(tr, ids, to) {
      const found = entries(tr, ids);
      const dest = resolve(tr, to);
      if (!found || found.length === 0 || dest === null) return false;
      const sorted = [...found].sort((a, b) => a.pos - b.pos);
      if (sorted.some((e) => dest >= e.pos && dest <= e.pos + e.node.nodeSize)) return false;
      const startSteps = tr.steps.length;
      removeMoving(tr, sorted);
      const mapped = tr.mapping.slice(startSteps).map(dest);
      if (
        !insertAt(
          tr,
          mapped,
          sorted.map((e) => e.node),
        )
      )
        return false;
      try {
        tr.doc.check();
      } catch {
        return false;
      }
      return true;
    },
    moveWrapped(tr, ids, to, wrap) {
      const found = entries(tr, ids);
      const dest = resolve(tr, to);
      const type = schema.nodes[wrap.type];
      if (!found || found.length === 0 || dest === null || !type) return false;
      const sorted = [...found].sort((a, b) => a.pos - b.pos);
      if (sorted.some((e) => dest >= e.pos && dest <= e.pos + e.node.nodeSize)) return false;
      const attrs = (extra: Record<string, unknown>): Record<string, unknown> =>
        "id" in (type.spec.attrs ?? {}) ? { id: deps.newId(), ...extra } : extra;
      const nodes = sorted.map((e) => e.node);
      const made =
        wrap.kind === "list"
          ? [type.create(attrs({}), Fragment.from(nodes))]
          : nodes.map((n) =>
              type.create(attrs(wrap.type === "taskItem" ? { checked: false } : {}), n),
            );
      const startSteps = tr.steps.length;
      removeMoving(tr, sorted);
      if (!insertAt(tr, tr.mapping.slice(startSteps).map(dest), made)) return false;
      try {
        tr.doc.check();
      } catch {
        return false;
      }
      return true;
    },
    duplicate(tr, ids) {
      const found = entries(tr, ids);
      if (!found) return null;
      const out: BlockId[] = [];
      for (const e of [...found].sort((a, b) => b.pos - a.pos)) {
        const json = freshenIds(e.node.toJSON() as JSONObject, schema, deps.newId);
        if (!insertAt(tr, e.pos + e.node.nodeSize, [schema.nodeFromJSON(json)])) return null;
        const id = isRecord(json["attrs"]) ? json["attrs"]["id"] : undefined;
        if (typeof id === "string" && isBlockId(id)) out.unshift(id);
      }
      return out;
    },
    remove(tr, ids) {
      const found = entries(tr, ids);
      if (!found || found.length === 0) return false;
      for (const e of [...found].sort((a, b) => b.pos - a.pos))
        tr.delete(e.pos, e.pos + e.node.nodeSize);
      if (tr.doc.childCount === 0) {
        const filler = schema.topNodeType.createAndFill();
        if (!filler) return false;
        tr.replaceWith(0, 0, filler.content);
      }
      try {
        tr.doc.check();
      } catch {
        return false;
      }
      return true;
    },
  };
}
