import type { ProseNode } from "../kernel/index.ts";
import type { ThreadRange } from "./types.ts";

/** The `comment` mark's name (the feature id is the same). */
export const COMMENT_MARK = "comment";

/** Transaction meta raised by `Mod-Alt-m` / `requestComment`: the comments API turns it into the `commentRequest` event. */
export const COMMENT_REQUEST_META = "muharrir:commentRequest";

/** Transaction meta carrying the document position of a click on commented text (becomes the `commentClick` event). */
export const COMMENT_CLICK_META = "muharrir:commentClick";

/** Thread ids are opaque but never markup: this is what a mark may carry (a store may use UUIDs, Convex ids …). */
export const THREAD_ID: RegExp = /^[A-Za-z0-9_:.-]{1,128}$/;

// module-state-ok: per-document-value memo (WeakMap keyed by the immutable node), not editor state
const cache = new WeakMap<ProseNode, ReadonlyMap<string, readonly ThreadRange[]>>();

/**
 * Where each thread's text is in the document: `threadId → merged ranges`. One scan per document value (memoized),
 * so panels and orphan detection never pay per keystroke — only when asked.
 */
export function scanThreads(doc: ProseNode): ReadonlyMap<string, readonly ThreadRange[]> {
  const hit = cache.get(doc);
  if (hit) return hit;
  const found = new Map<string, ThreadRange[]>();
  doc.descendants((node, pos) => {
    if (!node.isText) return true;
    for (const mark of node.marks) {
      if (mark.type.name !== COMMENT_MARK) continue;
      const id = mark.attrs["threadId"];
      if (typeof id !== "string") continue;
      const list = found.get(id) ?? [];
      const last = list[list.length - 1];
      const to = pos + node.nodeSize;
      if (last && last.to === pos) list[list.length - 1] = { from: last.from, to };
      else list.push({ from: pos, to });
      found.set(id, list);
    }
    return false;
  });
  cache.set(doc, found);
  return found;
}

/** Thread ids whose text covers `pos` (innermost = shortest range first). */
export function threadsAt(doc: ProseNode, pos: number): readonly string[] {
  const hits: { id: string; size: number }[] = [];
  for (const [id, ranges] of scanThreads(doc)) {
    for (const r of ranges)
      if (pos >= r.from && pos <= r.to) hits.push({ id, size: r.to - r.from });
  }
  return hits.sort((a, b) => a.size - b.size).map((h) => h.id);
}

/** Id of the block (a node with an `id`) that contains `pos`, or `null`. */
export function blockIdAt(doc: ProseNode, pos: number): string | null {
  const $pos = doc.resolve(Math.max(0, Math.min(doc.content.size, pos)));
  for (let depth = $pos.depth; depth > 0; depth--) {
    const id = $pos.node(depth).attrs["id"];
    if (typeof id === "string") return id;
  }
  return null;
}

/** A short snapshot of the commented text (for the orphan list). */
export function quoteOf(doc: ProseNode, from: number, to: number, max = 200): string {
  const text = doc.textBetween(from, to, " ").replace(/\s+/g, " ").trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}
