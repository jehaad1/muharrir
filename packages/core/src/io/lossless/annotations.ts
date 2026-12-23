import type { JNode, LossyKeys } from "./reconcile.ts";

type Mark = NonNullable<JNode["marks"]>[number];

/** Can Markdown not write this mark at all (a comment, a text color, a font size)? */
export const isLossyMark = (type: string | undefined, lossy: LossyKeys): boolean => {
  const drops = lossy(type ?? "");
  return drops.has("*") || drops.has(type ?? "");
};

/** One character per position: atoms and line breaks count as one, like in the editor. */
const plain = (inline: readonly JNode[]): string => inline.map((n) => n.text ?? "\uFFFC").join("");

/** Where a range of the old text is in the new one: around the edit, or `null` when its words are gone. */
function follower(
  old: string,
  next: string,
): (from: number, to: number) => readonly [number, number] | null {
  const max = Math.min(old.length, next.length);
  let head = 0;
  while (head < max && old[head] === next[head]) head++;
  let tail = 0;
  while (tail < max - head && old.at(-1 - tail) === next.at(-1 - tail)) tail++;
  const [tailAt, shift] = [old.length - tail, next.length - old.length];
  return (from, to) => {
    if (to <= head) return [from, to];
    if (from >= tailAt) return [from + shift, to + shift];
    // The words were touched or moved: the same words, when there is only one place they can be.
    const quote = old.slice(from, to);
    const at = next.indexOf(quote);
    if (at >= 0 && next.indexOf(quote, at + 1) < 0) return [at, at + quote.length];
    const start = from < head ? from : tailAt + shift;
    const end = to > tailAt ? to + shift : head;
    return start < end ? [start, end] : null;
  };
}

/** `inline` with `mark` on the characters `from`…`to`. */
function mark(inline: readonly JNode[], from: number, to: number, added: Mark): JNode[] {
  let at = 0;
  return inline.flatMap((node) => {
    const start = at;
    const size = node.text?.length ?? 1;
    at += size;
    const [a, b] = [Math.max(from - start, 0), Math.min(to - start, size)];
    if (a >= b) return [node];
    const marked = { ...node, marks: [...(node.marks ?? []), added] };
    if (node.text === undefined) return [marked];
    const { text } = node;
    return [
      { ...node, text: text.slice(0, a) },
      { ...marked, text: text.slice(a, b) },
      { ...node, text: text.slice(b) },
    ].filter((n) => n.text !== "");
  });
}

/** The marks Markdown dropped from `old`, back on the same words of its edited version `next` (EC-LSS-08). */
export function carryMarks(
  old: readonly JNode[],
  next: readonly JNode[],
  lossy: LossyKeys,
): JNode[] {
  if (!old.some((n) => n.marks?.some((m) => isLossyMark(m.type, lossy)))) return [...next];
  const follow = follower(plain(old), plain(next));
  let out = [...next];
  let at = 0;
  for (const node of old) {
    const start = at;
    at += node.text?.length ?? 1;
    for (const m of node.marks ?? []) {
      const place = isLossyMark(m.type, lossy) ? follow(start, at) : null;
      if (place) out = mark(out, place[0], place[1], m);
    }
  }
  return out;
}

/** Ids of the comment threads anchored in a document. */
export function threadsOf(doc: JNode): Set<string> {
  const ids = new Set<string>();
  const walk = (n: JNode): void => {
    for (const m of n.marks ?? []) if (m.type === "comment") ids.add(String(m.attrs?.["threadId"]));
    if (Array.isArray(n.content)) n.content.forEach(walk);
  };
  walk(doc);
  return ids;
}
