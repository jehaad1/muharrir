import { countGraphemes } from "../io/stats.ts";
import {
  type Fragment,
  type ProseNode,
  ReplaceAroundStep,
  ReplaceStep,
  type Transaction,
} from "../kernel/index.ts";

/** The content limits the transaction guard enforces (`docs/internals/schema.md §11`). */
export type LimitKind = "blocks" | "depth" | "characters";

/** A refused edit: which limit and its configured maximum (reported identically by every entry point, EC-LIM-03). */
export interface Refusal {
  readonly kind: LimitKind;
  readonly max: number;
}

/** Block count of a fragment (every block node; text blocks are not entered). */
export function countBlocks(fragment: Fragment): number {
  let n = 0;
  fragment.descendants((node) => {
    if (node.isBlock) n += 1;
    return !node.isTextblock;
  });
  return n;
}

/** Nesting height of a fragment: `0` for inline content, `1` for a paragraph, `2` for a list item holding one, … */
export function heightOf(fragment: Fragment): number {
  let h = 0;
  fragment.forEach((node) => {
    if (node.isBlock) h = Math.max(h, 1 + heightOf(node.content));
  });
  return h;
}

/**
 * Upper bound of the blocks a transaction adds: every block in its inserted slices (merges and removals are not
 * subtracted, so the bound never undercounts). Typing is an inline slice and costs nothing.
 */
export function blocksAdded(tr: Transaction): number {
  let added = 0;
  for (const step of tr.steps) {
    if (step instanceof ReplaceStep || step instanceof ReplaceAroundStep)
      added += countBlocks(step.slice.content);
  }
  return added;
}

/**
 * Would a structural step nest blocks deeper than `max`? Only steps that insert blocks are inspected (the insertion
 * depth plus the inserted slice's height), so a keystroke costs nothing.
 */
export function nestsTooDeep(tr: Transaction, max: number): boolean {
  for (let i = 0; i < tr.steps.length; i++) {
    const step = tr.steps[i];
    const before = tr.docs[i];
    if (!before || !(step instanceof ReplaceStep || step instanceof ReplaceAroundStep)) continue;
    let height = heightOf(step.slice.content);
    if (step instanceof ReplaceAroundStep) {
      // A wrap: the kept gap nests under the new wrappers.
      height += heightOf(before.slice(step.gapFrom, step.gapTo).content);
      if (height === 0) continue;
    } else if (height === 0) continue;
    if (before.resolve(step.from).depth + height > max) return true;
  }
  return false;
}

/** Exact number of blocks in a document (an O(n) scan, used only when the cheap bound reaches the limit). */
export const blocksIn = (doc: ProseNode): number => countBlocks(doc.content);

/** Limits the guard enforces (a subset of `GuardState`, so this file does not depend on the guard). */
export interface LimitSettings {
  readonly maxBlocks: number;
  readonly maxDepth: number;
  readonly maxCharacters: number;
}

/**
 * The first limit a transaction would break, or `null`. `trackedBlocks` is the guard's running upper bound of the
 * document's blocks; the exact O(n) count runs only when that bound reaches the limit. Edits that do not grow the
 * document past a limit are always allowed, so an over-limit document can still shrink.
 */
export function limitRefusal(
  tr: Transaction,
  before: ProseNode,
  limits: LimitSettings,
  trackedBlocks: number,
): Refusal | null {
  if (Number.isFinite(limits.maxBlocks) && trackedBlocks + blocksAdded(tr) > limits.maxBlocks) {
    const exact = blocksIn(tr.doc);
    if (exact > limits.maxBlocks && exact > blocksIn(before))
      return { kind: "blocks", max: limits.maxBlocks };
  }
  if (Number.isFinite(limits.maxDepth) && nestsTooDeep(tr, limits.maxDepth))
    return { kind: "depth", max: limits.maxDepth };
  if (
    Number.isFinite(limits.maxCharacters) &&
    tr.doc.content.size > limits.maxCharacters &&
    countGraphemes(tr.doc.textContent) > limits.maxCharacters
  )
    return { kind: "characters", max: limits.maxCharacters };
  return null;
}
