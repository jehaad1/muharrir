import { type BlockId, isBlockId } from "../ids/generate.ts";
import type { ProseNode } from "../kernel/index.ts";
import type { BlockChange } from "./types.ts";

/** Index of idable nodes by id; node identity detects updates (PM nodes are immutable, structurally shared). */
export type BlockSnapshot = ReadonlyMap<string, ProseNode>;

/** Collect every node carrying a valid `id` attribute. O(n), called lazily. */
export function snapshotBlocks(doc: ProseNode): BlockSnapshot {
  const map = new Map<string, ProseNode>();
  doc.descendants((node) => {
    const id = node.attrs["id"];
    if (typeof id === "string" && isBlockId(id)) map.set(id, node);
    return true;
  });
  return map;
}

/** Diff two snapshots into block changes. */
export function diffBlocks(prev: BlockSnapshot, next: BlockSnapshot): readonly BlockChange[] {
  const out: BlockChange[] = [];
  for (const [id, node] of next) {
    const before = prev.get(id);
    const bid = id as BlockId; // as-ok: keys originate from isBlockId()
    if (!before) out.push({ kind: "insert", id: bid, type: node.type.name });
    else if (before !== node) out.push({ kind: "update", id: bid, type: node.type.name });
  }
  for (const [id, node] of prev) {
    if (!next.has(id)) out.push({ kind: "delete", id: id as BlockId, type: node.type.name }); // as-ok: see above
  }
  return out;
}
