import type { Transaction } from "../kernel/index.ts";

/** Written by the Yjs binding from another client. */
export const isYSync = (tr: { getMeta(key: string): unknown }): boolean =>
  (tr.getMeta("y-sync$") as { isChangeOrigin?: boolean } | undefined)?.isChangeOrigin === true;

/** A transaction that came from another client (our OT client or a Yjs sync): never append to it (AGENTS.md §9). */
export const isRemote = (tr: { getMeta(key: string): unknown }): boolean =>
  tr.getMeta("muharrir:remote") === true || isYSync(tr);

/**
 * The ranges of the new document a transaction replaced.
 *
 * @example
 * changedRanges(tr); // [[12, 15]]
 * @since 1.0.0
 */
export function changedRanges(tr: Transaction): [number, number][] {
  const out: [number, number][] = [];
  tr.mapping.maps.forEach((map, i) => {
    const rest = tr.mapping.slice(i + 1);
    map.forEach((_oldStart, _oldEnd, newStart, newEnd) => {
      out.push([rest.map(newStart, -1), rest.map(newEnd, 1)]);
    });
  });
  return out;
}
