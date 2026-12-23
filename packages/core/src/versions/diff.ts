import type { JSONObject, JSONValue } from "../internal/json.ts";
import { segments } from "../internal/segment.ts";
import { hashJSON } from "../stores/hash.ts";

/** One run of an inline text diff. */
export interface TextOp {
  readonly op: "equal" | "insert" | "delete";
  readonly text: string;
}

/** A block-level difference between two documents. Blocks are matched by id, then by content. */
export type BlockDiff =
  | {
      readonly kind: "added";
      readonly id: string | null;
      readonly index: number;
      readonly block: JSONObject;
    }
  | {
      readonly kind: "removed";
      readonly id: string | null;
      readonly index: number;
      readonly block: JSONObject;
    }
  | {
      readonly kind: "moved";
      readonly id: string | null;
      readonly from: number;
      readonly to: number;
    }
  | {
      readonly kind: "changed";
      readonly id: string | null;
      readonly index: number;
      readonly before: JSONObject;
      readonly after: JSONObject;
      /** Attribute names whose value differs (`id` excluded). */
      readonly attrs: readonly string[];
      /** Word-level text diff (`null` when the text is identical). */
      readonly text: readonly TextOp[] | null;
      /** The block's inner structure (types/nesting) differs, e.g. a list item was added. */
      readonly structural: boolean;
    };

type Obj = { readonly [key: string]: JSONValue };
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const isList = (v: unknown): v is readonly JSONValue[] => Array.isArray(v);

// Above this many token pairs the LCS is skipped: the differing middle is reported as one replace.
const MAX_LCS_CELLS = 2_000_000;

/** Remove `null`/`undefined` attribute values so compact and full JSON of the same document hash identically. */
function dropNulls(value: JSONValue | undefined): JSONValue | undefined {
  if (Array.isArray(value)) return value.map((v) => dropNulls(v) ?? null);
  if (value && typeof value === "object") {
    const out: Record<string, JSONValue> = {};
    for (const [k, v] of Object.entries(value)) {
      const cleaned = dropNulls(v);
      if (cleaned !== null && cleaned !== undefined) out[k] = cleaned;
    }
    return out;
  }
  return value;
}

/** Stable content hash of a document (same hash for compact and full JSON, key order irrelevant). Not cryptographic. */
export function docHash(json: JSONObject): string {
  return hashJSON(dropNulls(json) ?? null);
}

const idOf = (block: JSONObject): string | null => {
  const attrs = block["attrs"];
  const id = isObj(attrs) ? attrs["id"] : undefined;
  return typeof id === "string" ? id : null;
};

const withoutId = (block: JSONObject): JSONObject => {
  const attrs = block["attrs"];
  if (!isObj(attrs) || !("id" in attrs)) return block;
  const { id: _id, ...rest } = attrs;
  return { ...block, attrs: rest };
};

/** Plain text of a block; nested textblocks are separated by a newline. */
export function blockText(node: JSONValue | undefined): string {
  if (!isObj(node)) return "";
  if (node["type"] === "text") return typeof node["text"] === "string" ? node["text"] : "";
  const content = node["content"];
  if (!isList(content)) return node["type"] === "hardBreak" ? "\n" : "";
  const parts = content.map((c) => blockText(c));
  const textblock = content.every((c) => {
    const type = isObj(c) ? c["type"] : undefined;
    return (
      type === "text" ||
      type === "hardBreak" ||
      type === "mention" ||
      type === "date" ||
      type === "emoji"
    );
  });
  return textblock ? parts.join("") : parts.filter((p) => p !== "").join("\n");
}

/** The sequence of node types below a block (structure fingerprint). */
function shape(node: JSONValue | undefined, out: string[] = []): string[] {
  if (!isObj(node)) return out;
  const type = node["type"];
  if (typeof type === "string" && type !== "text") out.push(type);
  const children = node["content"];
  if (isList(children)) for (const c of children) shape(c, out);
  return out;
}

function tokens(text: string): string[] {
  const parts = segments(text, "word");
  return parts
    ? parts.map((s) => s.segment)
    : (text.match(/\s+|[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]/gu) ?? []);
}

function push(ops: TextOp[], op: TextOp["op"], text: string): void {
  if (text === "") return;
  const last = ops[ops.length - 1];
  if (last?.op === op) ops[ops.length - 1] = { op, text: last.text + text };
  else ops.push({ op, text });
}

/** Word-level diff of two strings (Unicode word boundaries via `Intl.Segmenter`; prefix/suffix trimmed, LCS in between). */
export function diffText(before: string, after: string): readonly TextOp[] {
  if (before === after) return before === "" ? [] : [{ op: "equal", text: before }];
  const a = tokens(before);
  const b = tokens(after);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const ops: TextOp[] = [];
  push(ops, "equal", a.slice(0, start).join(""));
  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);
  if (midA.length * midB.length > MAX_LCS_CELLS) {
    push(ops, "delete", midA.join(""));
    push(ops, "insert", midB.join(""));
  } else {
    const n = midA.length;
    const m = midB.length;
    const table: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--)
      for (let j = m - 1; j >= 0; j--)
        (table[i] as Uint32Array)[j] =
          midA[i] === midB[j]
            ? ((table[i + 1] as Uint32Array)[j + 1] ?? 0) + 1
            : Math.max(
                (table[i + 1] as Uint32Array)[j] ?? 0,
                (table[i] as Uint32Array)[j + 1] ?? 0,
              );
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (midA[i] === midB[j]) {
        push(ops, "equal", midA[i] ?? "");
        i++;
        j++;
      } else if (
        ((table[i + 1] as Uint32Array)[j] ?? 0) >= ((table[i] as Uint32Array)[j + 1] ?? 0)
      ) {
        push(ops, "delete", midA[i] ?? "");
        i++;
      } else {
        push(ops, "insert", midB[j] ?? "");
        j++;
      }
    }
    push(ops, "delete", midA.slice(i).join(""));
    push(ops, "insert", midB.slice(j).join(""));
  }
  push(ops, "equal", a.slice(endA).join(""));
  return ops;
}

const blocksOf = (doc: JSONObject): JSONObject[] => {
  const content = doc["content"];
  return isList(content) ? content.filter((c): c is JSONObject => isObj(c)) : [];
};

/** Longest increasing subsequence of `seq` (indices into `seq`), O(n log n). */
function lis(seq: readonly number[]): Set<number> {
  const tails: number[] = [];
  const prev: number[] = new Array(seq.length).fill(-1);
  for (let i = 0; i < seq.length; i++) {
    const value = seq[i] ?? 0;
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((seq[tails[mid] ?? 0] ?? 0) < value) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0) prev[i] = tails[lo - 1] ?? -1;
    tails[lo] = i;
  }
  const keep = new Set<number>();
  let k = tails[tails.length - 1] ?? -1;
  while (k >= 0) {
    keep.add(k);
    k = prev[k] ?? -1;
  }
  return keep;
}

/** Exact-content LCS over the blocks still unmatched; returns `[aIndex, bIndex]` pairs. */
function matchByContent(
  a: readonly JSONObject[],
  b: readonly JSONObject[],
  freeA: readonly number[],
  freeB: readonly number[],
): [number, number][] {
  const sig = (block: JSONObject): string => hashJSON(dropNulls(withoutId(block)) ?? null);
  const sa = freeA.map((i) => sig(a[i] as JSONObject));
  const sb = freeB.map((j) => sig(b[j] as JSONObject));
  const n = sa.length;
  const m = sb.length;
  if (n * m > MAX_LCS_CELLS) return [];
  const table: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      (table[i] as Uint32Array)[j] =
        sa[i] === sb[j]
          ? ((table[i + 1] as Uint32Array)[j + 1] ?? 0) + 1
          : Math.max((table[i + 1] as Uint32Array)[j] ?? 0, (table[i] as Uint32Array)[j + 1] ?? 0);
  const pairs: [number, number][] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (sa[i] === sb[j]) {
      pairs.push([freeA[i] as number, freeB[j] as number]);
      i++;
      j++;
    } else if (((table[i + 1] as Uint32Array)[j] ?? 0) >= ((table[i] as Uint32Array)[j + 1] ?? 0))
      i++;
    else j++;
  }
  return pairs;
}

const attrsOf = (block: JSONObject): Record<string, JSONValue> => {
  const attrs = block["attrs"];
  return isObj(attrs) ? { ...attrs } : {};
};

function changedAttrs(a: JSONObject, b: JSONObject): string[] {
  const x = attrsOf(a);
  const y = attrsOf(b);
  const keys = new Set([...Object.keys(x), ...Object.keys(y)]);
  keys.delete("id");
  return [...keys]
    .filter((k) => hashJSON(dropNulls(x[k]) ?? null) !== hashJSON(dropNulls(y[k]) ?? null))
    .sort();
}

/**
 * Block-level difference between two documents (top-level blocks; nested content is compared inside its block).
 * Matching: block ids first, then exact content, then same-type neighbors between matched anchors (an edited
 * block without a stable id). Moves are the matched blocks outside the longest in-order run. Pure and DOM-free.
 * @example
 * ```tsx
 * import { diffDocs } from "@muharrir/core";
 *
 * const changes = diffDocs(doc, editor.getJSON()).filter((d) => d.kind !== "moved");
 * ```
 */
export function diffDocs(before: JSONObject, after: JSONObject): readonly BlockDiff[] {
  const a = blocksOf(before);
  const b = blocksOf(after);
  const matchA = new Map<number, number>(); // a index → b index
  const idsB = new Map<string, number>();
  b.forEach((block, j) => {
    const id = idOf(block);
    if (id !== null && !idsB.has(id)) idsB.set(id, j);
  });
  const usedB = new Set<number>();
  a.forEach((block, i) => {
    const id = idOf(block);
    const j = id === null ? undefined : idsB.get(id);
    if (j !== undefined && !usedB.has(j)) {
      matchA.set(i, j);
      usedB.add(j);
    }
  });
  const free = (size: number, taken: (n: number) => boolean): number[] =>
    Array.from({ length: size }, (_, n) => n).filter((n) => !taken(n));
  for (const [i, j] of matchByContent(
    a,
    b,
    free(a.length, (i) => matchA.has(i)),
    free(b.length, (j) => usedB.has(j)),
  )) {
    matchA.set(i, j);
    usedB.add(j);
  }
  // Between matched anchors, pair leftover blocks of the same type in order (an edited block that has no id).
  const anchors = [...matchA.entries()].sort((x, y) => x[0] - y[0]);
  const bounds: [number, number, number, number][] = [];
  let pa = 0;
  let pb = 0;
  for (const [i, j] of [...anchors, [a.length, b.length] as [number, number]]) {
    bounds.push([pa, i, pb, j]);
    pa = i + 1;
    pb = j + 1;
  }
  for (const [a0, a1, b0, b1] of bounds) {
    const freeA = free(a1 - a0, (n) => matchA.has(a0 + n)).map((n) => a0 + n);
    const freeB = free(b1 - b0, (n) => usedB.has(b0 + n)).map((n) => b0 + n);
    for (let k = 0; k < Math.min(freeA.length, freeB.length); k++) {
      const i = freeA[k] as number;
      const j = freeB[k] as number;
      if (a[i]?.["type"] === b[j]?.["type"] && idOf(a[i] as JSONObject) === null) {
        matchA.set(i, j);
        usedB.add(j);
      } else break;
    }
  }

  const out: BlockDiff[] = [];
  const order = [...matchA.entries()].sort((x, y) => x[0] - y[0]);
  const keep = lis(order.map(([, j]) => j));
  order.forEach(([i, j], rank) => {
    const x = a[i] as JSONObject;
    const y = b[j] as JSONObject;
    if (!keep.has(rank)) out.push({ kind: "moved", id: idOf(y) ?? idOf(x), from: i, to: j });
    if (hashJSON(dropNulls(x) ?? null) === hashJSON(dropNulls(y) ?? null)) return;
    const textBefore = blockText(x);
    const textAfter = blockText(y);
    const attrs = changedAttrs(x, y);
    const structural = x["type"] !== y["type"] || shape(x).join() !== shape(y).join();
    out.push({
      kind: "changed",
      id: idOf(y) ?? idOf(x),
      index: j,
      before: x,
      after: y,
      attrs,
      text: textBefore === textAfter ? null : diffText(textBefore, textAfter),
      structural,
    });
  });
  a.forEach((block, i) => {
    if (!matchA.has(i)) out.push({ kind: "removed", id: idOf(block), index: i, block });
  });
  b.forEach((block, j) => {
    if (!usedB.has(j)) out.push({ kind: "added", id: idOf(block), index: j, block });
  });
  const position = (d: BlockDiff): number =>
    d.kind === "moved" ? d.to : d.kind === "removed" ? d.index - 0.5 : d.index;
  return out.sort((x, y) => position(x) - position(y));
}
