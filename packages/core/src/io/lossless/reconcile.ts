import type { JSONObject } from "../../internal/json.ts";
import { stableStringify } from "../../internal/json.ts";
import { carryMarks, isLossyMark, threadsOf } from "./annotations.ts";

/** A node of the document JSON. */
export type JNode = {
  type?: string;
  text?: string;
  attrs?: Record<string, unknown>;
  marks?: { type?: string; attrs?: Record<string, unknown> }[];
  content?: JNode[];
};

/** What reconciliation did, block by block (the numbers behind `EC-LSS-04`). */
export interface ReconcileReport {
  /** Blocks identical to the sidecar's: restored exactly (ids, attrs, everything). */
  readonly restored: number;
  /** Edited blocks re-attached to their sidecar counterpart (id and non-portable attributes recovered). */
  readonly reattached: number;
  /** Blocks only in the Markdown: new, with fresh ids — never merged with a different block. */
  readonly added: number;
  /** Sidecar blocks with no counterpart in the Markdown. */
  readonly removed: number;
  /** Edited blocks that matched several candidates equally well: left as new rather than guessed. */
  readonly ambiguous: number;
  /** Comment threads whose words are gone from the Markdown: the threads stay in the store, without a place. */
  readonly orphaned: readonly string[];
}

/** Which attributes of a node type Markdown cannot carry (taken from the sidecar when re-attaching). */
export type LossyKeys = (type: string) => ReadonlySet<string>;

const asNode = (n: unknown): JNode => n as JNode; // as-ok: JSON of our own documents
const kids = (n: JNode): JNode[] => (Array.isArray(n.content) ? n.content : []);
const isBlockContainer = (n: JNode): boolean =>
  kids(n).length > 0 && kids(n).every((c) => c.type !== "text" && !isInline(c));
// module-state-ok: immutable lookup of inline node names
const INLINE = new Set(["text", "hardBreak", "mathInline", "mention", "date", "emoji"]);
const isInline = (n: JNode): boolean => INLINE.has(n.type ?? "");

function textOf(n: JNode): string {
  if (typeof n.text === "string") return n.text;
  if (n.type === "hardBreak") return "\n";
  return kids(n)
    .map(textOf)
    .join(n.content?.every((c) => !isInline(c)) ? "\n" : "");
}

/** Exact signature: type, text, marks and portable attributes (everything Markdown round-trips). */
function signature(n: JNode, lossy: LossyKeys): string {
  const attrs: Record<string, unknown> = {};
  const skip = lossy(n.type ?? "");
  for (const [k, v] of Object.entries(n.attrs ?? {}))
    if (!skip.has(k) && v !== null && v !== undefined) attrs[k] = v;
  // Runs that differ only in marks Markdown cannot write are one run there.
  const runs: { text: string; marks: string }[] = [];
  for (const c of kids(n)) {
    const marks =
      typeof c.text === "string"
        ? (c.marks ?? [])
            .filter((m) => !isLossyMark(m.type, lossy))
            .map((m) => `${m.type}${stableStringify(m.attrs ?? {})}`)
            .join(",")
        : "";
    const last = runs.at(-1);
    if (typeof c.text !== "string") runs.push({ text: signature(c, lossy), marks: "node" });
    else if (last?.marks === marks) last.text += c.text;
    else runs.push({ text: c.text, marks });
  }
  return `${n.type}${stableStringify(attrs)}(${runs.map((x) => `${x.marks}:${x.text}`).join("|")})`;
}

const words = (s: string): string[] => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/** Similarity of two texts in 0..1: word-set Jaccard, character bigrams for scripts without spaces. */
function similarity(a: string, b: string): number {
  if (a === b) return 1;
  let sa = new Set(words(a));
  let sb = new Set(words(b));
  if (sa.size < 3 || sb.size < 3) {
    const bigrams = (s: string): Set<string> =>
      new Set(Array.from({ length: Math.max(0, s.length - 1) }, (_, i) => s.slice(i, i + 2)));
    sa = bigrams(a.toLowerCase());
    sb = bigrams(b.toLowerCase());
  }
  if (sa.size === 0 || sb.size === 0) return 0;
  let shared = 0;
  for (const w of sa) if (sb.has(w)) shared++;
  return shared / (sa.size + sb.size - shared);
}

/** Longest common subsequence of equal signatures, restricted to `[a0,a1) × [b0,b1)`; greedy beyond a size cap. */
function lcs(
  a: readonly string[],
  b: readonly string[],
  a0: number,
  a1: number,
  b0: number,
  b1: number,
): [number, number][] {
  const n = a1 - a0;
  const m = b1 - b0;
  if (n === 0 || m === 0) return [];
  if (n * m > 4_000_000) {
    // Too large for the DP table: match greedily in order (still exact, just not always maximal).
    const out: [number, number][] = [];
    let j = b0;
    for (let i = a0; i < a1; i++) {
      let k = j;
      while (k < b1 && a[i] !== b[k]) k++;
      if (k < b1) {
        out.push([i, k]);
        j = k + 1;
      }
    }
    return out;
  }
  const w = m + 1;
  const dp = new Uint32Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      dp[i * w + j] =
        a[a0 + i] === b[b0 + j]
          ? (dp[(i + 1) * w + j + 1] ?? 0) + 1
          : Math.max(dp[(i + 1) * w + j] ?? 0, dp[i * w + j + 1] ?? 0);
  const out: [number, number][] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[a0 + i] === b[b0 + j]) {
      out.push([a0 + i, b0 + j]);
      i++;
      j++;
    } else if ((dp[(i + 1) * w + j] ?? 0) >= (dp[i * w + j + 1] ?? 0)) i++;
    else j++;
  }
  return out;
}

function clone<T>(v: T): T {
  return structuredClone(v);
}

/** Remove ids (recursively) so the normalizer issues fresh ones: a new block must never inherit an identity. */
function stripIds(n: JNode): JNode {
  const out = clone(n);
  const walk = (x: JNode): void => {
    if (x.attrs && "id" in x.attrs) x.attrs["id"] = null;
    for (const c of kids(x)) walk(c);
  };
  walk(out);
  return out;
}

interface Counter {
  restored: number;
  reattached: number;
  added: number;
  removed: number;
  ambiguous: number;
}

const FUZZY_MIN = 0.55;
const FUZZY_MARGIN = 0.08;

/** Attach an edited Markdown block `b` to its sidecar block `a`: portable attributes from `b`, the rest from `a`. */
function attach(a: JNode, b: JNode, lossy: LossyKeys, count: Counter): JNode {
  // Markdown writes a block it has no syntax for as a paragraph: with the same words, it is still that block.
  if (b.type === "paragraph" && lossy(a.type ?? "").has("*") && textOf(a) === textOf(b))
    return clone(a);
  const out = clone(b);
  if (a.type === b.type) {
    const keep = lossy(b.type ?? "");
    const attrs: Record<string, unknown> = { ...(out.attrs ?? {}) };
    for (const [k, v] of Object.entries(a.attrs ?? {})) if (k === "id" || keep.has(k)) attrs[k] = v;
    out.attrs = attrs;
  } else out.attrs = { ...(out.attrs ?? {}), ...(a.attrs?.["id"] ? { id: a.attrs["id"] } : {}) };
  if (a.type === b.type && isBlockContainer(a) && isBlockContainer(b))
    out.content = align(kids(a), kids(b), lossy, count);
  else if (out.content) {
    out.content = out.content.map((c) => (c.attrs ? stripIds(c) : c));
    if (out.content.every(isInline)) out.content = carryMarks(kids(a), out.content, lossy);
  }
  return out;
}

/** Align two block lists and return the Markdown side with identities recovered. */
function align(aKids: JNode[], bKids: JNode[], lossy: LossyKeys, count: Counter): JNode[] {
  const aSig = aKids.map((n) => signature(n, lossy));
  const bSig = bKids.map((n) => signature(n, lossy));
  const matchOfB = new Map<number, number>(); // b index → a index
  const usedA = new Set<number>();
  for (const [i, j] of lcs(aSig, bSig, 0, aKids.length, 0, bKids.length)) {
    matchOfB.set(j, i);
    usedA.add(i);
  }
  // Moved blocks: identical signature anywhere, one-to-one.
  const freeA = new Map<string, number[]>();
  aSig.forEach((s, i) => {
    if (!usedA.has(i)) freeA.set(s, [...(freeA.get(s) ?? []), i]);
  });
  bSig.forEach((s, j) => {
    if (matchOfB.has(j)) return;
    const i = freeA.get(s)?.shift();
    if (i !== undefined) {
      matchOfB.set(j, i);
      usedA.add(i);
    }
  });
  // Edited blocks: best textual match among the still-free sidecar blocks, never a coin flip.
  const out: JNode[] = [];
  bKids.forEach((b, j) => {
    const exact = matchOfB.get(j);
    if (exact !== undefined) {
      out.push(clone(aKids[exact] as JNode)); // as-ok: index from the alignment
      count.restored++;
      return;
    }
    const bt = textOf(b);
    const scored: { i: number; s: number }[] = [];
    aKids.forEach((a, i) => {
      if (usedA.has(i)) return;
      const sameType = a.type === b.type;
      const s = similarity(textOf(a), bt);
      if (sameType ? s >= FUZZY_MIN : s >= 0.9) scored.push({ i, s: sameType ? s : s - 0.01 });
    });
    scored.sort((x, y) => y.s - x.s);
    const best = scored[0];
    const second = scored[1];
    if (!best) {
      out.push(stripIds(b));
      count.added++;
    } else if (second && best.s - second.s < FUZZY_MARGIN) {
      out.push(stripIds(b));
      count.ambiguous++;
      count.added++;
    } else {
      usedA.add(best.i);
      out.push(attach(aKids[best.i] as JNode, b, lossy, count)); // as-ok: index from scoring
      count.reattached++;
    }
  });
  count.removed += aKids.filter((_, i) => !usedA.has(i)).length;
  return out;
}

/**
 * Reconcile Markdown that was edited outside Muharrir with the sidecar it carried (`docs/internals/fidelity.md`, EC-LSS-04): unchanged
 * blocks come back exactly, edited ones are re-attached to their sidecar block by text similarity (only when the best
 * match is clearly better than the second), everything else is new. Pure; never throws on odd input.
 */
export function reconcileDocs(
  sidecarDoc: JSONObject,
  markdownDoc: JSONObject,
  lossy: LossyKeys,
): { readonly json: JSONObject; readonly report: ReconcileReport } {
  const count: Counter = { restored: 0, reattached: 0, added: 0, removed: 0, ambiguous: 0 };
  const a = asNode(sidecarDoc);
  const b = asNode(markdownDoc);
  const merged: JNode = {
    ...b,
    attrs: { ...(b.attrs ?? {}), ...(a.attrs ?? {}) },
    content: align(kids(a), kids(b), lossy, count),
  };
  const kept = threadsOf(merged);
  const orphaned = [...threadsOf(a)].filter((id) => !kept.has(id));
  return { json: merged as JSONObject, report: { ...count, orphaned } }; // as-ok: JSON in, JSON out
}
