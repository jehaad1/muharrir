import type { ProseNode } from "../kernel/index.ts";
import { type FoldConfig, type Folded, fold, foldKey } from "./fold.ts";

/** Placeholder for inline atoms: keeps offsets aligned and cannot match user text. */
export const ATOM = "￼";

/** Searchable text of one textblock plus an exact offset → position map (relative to the block's content start). */
export interface BlockText {
  readonly text: string;
  /** Offset (relative to the block's content start) of the node holding character `i` of `text`. */
  at(i: number): number;
  readonly hasAtoms: boolean;
  folded(config: FoldConfig): Folded;
}

// WeakMap memo keyed by immutable textblock nodes: unchanged blocks are shared across doc versions, so the
// index is maintained incrementally for free (O(changed blocks)) and is garbage-collected with the doc.
// module-state-ok: WeakMap memo keyed by immutable nodes
const cache = new WeakMap<ProseNode, BlockText>();

/** Build (or reuse) the search text of a textblock. */
export function blockText(block: ProseNode): BlockText {
  const hit = cache.get(block);
  if (hit) return hit;
  let text = "";
  let hasAtoms = false;
  let plain = true; // text nodes only: character i lives at offset i, so no map is needed
  block.forEach((child) => {
    if (child.isText) text += child.text ?? "";
    else {
      plain = false;
      text += child.type.name === "hardBreak" ? "\n" : ATOM;
      if (child.type.name !== "hardBreak") hasAtoms = true;
    }
  });
  let map: Uint32Array | null = null;
  const buildMap = (): Uint32Array => {
    const out: number[] = [];
    block.forEach((child, offset) => {
      if (child.isText) for (let i = 0; i < (child.text?.length ?? 0); i++) out.push(offset + i);
      else out.push(offset);
    });
    return Uint32Array.from(out);
  };
  const folds = new Map<string, Folded>();
  const entry: BlockText = {
    text,
    at(i) {
      if (plain) return i;
      map ??= buildMap();
      return map[i] ?? i;
    },
    hasAtoms,
    folded(config) {
      const key = foldKey(config);
      let f = folds.get(key);
      if (!f) {
        f = fold(text, config);
        folds.set(key, f);
      }
      return f;
    },
  };
  cache.set(block, entry);
  return entry;
}
