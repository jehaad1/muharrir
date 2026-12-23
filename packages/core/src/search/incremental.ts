import type { ProseNode } from "../kernel/index.ts";
import type { SearchEngine } from "./engine.ts";
import type { Match, SearchQuery, SearchResult } from "./types.ts";

/** The single replaced region between two versions of a document: `[start, endA)` became `[start, endB)`. */
interface Edit {
  readonly start: number;
  readonly endA: number;
  readonly endB: number;
}

/**
 * The smallest region that differs between two documents (unchanged subtrees are shared, so this is a pointer
 * comparison per top-level block, not a text comparison). `null` when they are equal.
 */
export function diffDocs(before: ProseNode, after: ProseNode): Edit | null {
  const start = before.content.findDiffStart(after.content);
  if (start === null) return null;
  const end = before.content.findDiffEnd(after.content);
  if (!end) return null;
  // Repeated content can make the end land before the start; push both ends past it.
  const over = Math.max(0, start - Math.min(end.a, end.b));
  return { start, endA: end.a + over, endB: end.b + over };
}

/** Position `pos` moved from the old document to the new one (positions inside the edit clamp to its edges). */
export function mapThrough(edit: Edit, pos: number, assoc: 1 | -1): number {
  if (pos <= edit.start) return pos;
  if (pos >= edit.endA) return pos + (edit.endB - edit.endA);
  return assoc > 0 ? edit.endB : edit.start;
}

/** Start of the textblock containing `pos` (or `pos` itself when it sits between blocks). */
function blockStart(doc: ProseNode, pos: number): number {
  const $pos = doc.resolve(Math.min(pos, doc.content.size));
  for (let d = $pos.depth; d > 0; d--) if ($pos.node(d).isTextblock) return $pos.before(d);
  return pos;
}

/** End of the textblock containing `pos` (or `pos` itself when it sits between blocks). */
function blockEnd(doc: ProseNode, pos: number): number {
  const $pos = doc.resolve(Math.min(pos, doc.content.size));
  for (let d = $pos.depth; d > 0; d--) if ($pos.node(d).isTextblock) return $pos.after(d);
  return pos;
}

/**
 * Bring `previous` (the result for `before`) up to date for `after` by rescanning only the textblocks around the
 * edit and shifting every other match (`docs/internals/search.md`: no full rescan per keystroke). The answer is identical to a full
 * scan; `null` means "cannot be done incrementally, scan everything" (truncated result, scoped query, huge change).
 */
export function refreshResult(
  engine: SearchEngine,
  before: ProseNode,
  after: ProseNode,
  previous: SearchResult,
  query: SearchQuery,
): SearchResult | null {
  if (previous.truncated || previous.error || (query.scope ?? "document") !== "document")
    return null;
  const t0 = performance.now();
  const edit = diffDocs(before, after);
  if (!edit) return previous;
  const zoneStart = blockStart(after, edit.start);
  const zoneEndNew = blockEnd(after, edit.endB);
  const zoneEndOld = blockEnd(before, edit.endA);
  const delta = zoneEndNew - zoneEndOld;
  const fresh = engine.search(after, {
    ...query,
    scope: { range: { from: zoneStart, to: zoneEndNew } },
  });
  if (fresh.error || fresh.truncated) return null;
  const merged: Match[] = [];
  const push = (m: Match, shift: number): void => {
    merged.push({
      ...m,
      id: merged.length,
      from: m.from + shift,
      to: m.to + shift,
      blockPos: m.blockPos + shift,
    });
  };
  for (const m of previous.matches) if (m.to <= zoneStart) push(m, 0);
  for (const m of fresh.matches) push(m, 0);
  for (const m of previous.matches) if (m.from >= zoneEndOld) push(m, delta);
  if (merged.length > (query.maxMatches ?? 100_000)) return null;
  return {
    matches: merged,
    total: merged.length,
    truncated: false,
    durationMs: performance.now() - t0,
  };
}
