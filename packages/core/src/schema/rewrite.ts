import { Fragment, type ProseNode, type Transaction } from "../kernel/index.ts";

/** Replaces a node (children already rewritten) with its edited version. */
export type NodeEdit = (node: ProseNode) => ProseNode;

/**
 * Apply many node edits in ONE step by rebuilding only the smallest enclosing sibling range.
 * Per-node steps copy the sibling array each time (O(n) each → O(n²) for bulk operations such as
 * replace-all or large-paste id repair); this is O(range) once. Positions refer to `tr.doc`.
 */
export function rewriteNodes(tr: Transaction, edits: ReadonlyMap<number, NodeEdit>): void {
  if (edits.size === 0) return;
  const positions = [...edits.keys()].sort((a, b) => a - b);
  const hasEditIn = (lo: number, hi: number): boolean => {
    let a = 0;
    let b = positions.length;
    while (a < b) {
      const mid = (a + b) >> 1;
      if ((positions[mid] ?? 0) < lo) a = mid + 1;
      else b = mid;
    }
    return a < positions.length && (positions[a] ?? Number.POSITIVE_INFINITY) < hi;
  };
  const rebuild = (node: ProseNode, pos: number): ProseNode => {
    if (!hasEditIn(pos, pos + node.nodeSize)) return node;
    let rebuilt = node;
    if (!node.isLeaf && node.childCount > 0) {
      const kids: ProseNode[] = [];
      let changed = false;
      node.forEach((child, offset) => {
        const next = rebuild(child, pos + 1 + offset);
        if (next !== child) changed = true;
        kids.push(next);
      });
      if (changed) rebuilt = node.copy(Fragment.fromArray(kids));
    }
    const edit = edits.get(pos);
    return edit ? edit(rebuilt) : rebuilt;
  };
  const doc = tr.doc;
  const first = positions[0] ?? 0;
  const last = positions[positions.length - 1] ?? 0;
  const $a = doc.resolve(first);
  const depth = $a.sharedDepth(last);
  const $b = doc.resolve(last);
  const from = $a.index(depth);
  const to = $b.index(depth) + 1;
  const parent = $a.node(depth);
  const start = $a.posAtIndex(from, depth);
  const end = $a.posAtIndex(to, depth);
  const kids: ProseNode[] = [];
  let pos = start;
  for (let i = from; i < to; i++) {
    const child = parent.child(i);
    kids.push(rebuild(child, pos));
    pos += child.nodeSize;
  }
  tr.replaceWith(start, end, Fragment.fromArray(kids));
}
