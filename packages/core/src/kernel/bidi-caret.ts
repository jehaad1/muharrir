import type { EditorView } from "./pm.ts";

type Way = "ltr" | "rtl";
/** A caret: a vertical line in viewport coordinates. */
interface Caret {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

const RTL = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u;
/** Any sign of the right-to-left blocks, punctuation and digits included. */
const MIXES = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;
const LETTER = /\p{L}/u;
const DIGIT = /\p{Nd}/u;
/** Letters after which a European digit counts as an Arabic one. */
const ARABIC = /[\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}]/u;
const EUROPEAN_DIGIT = /[0-9۰-۹]/u;
/** Signs that belong to the European number they touch (5%, $5). */
const NUMBER_SIGN = /[%٪‰؉$€£¥¢°#]/u;
/** Signs between two digits of one number: in any number (1.5, ٣،٥), and in a European one only (3-5). */
const SEPARATOR = /[.,:/،]/u;
const EUROPEAN_SEPARATOR = /[+-]/u;
/** What is drawn on the character before it: a vowel sign, the second half of a surrogate pair. */
const CONTINUES = /[\p{M}\u{dc00}-\u{dfff}\u200d]/u;

/** How much of a long line is read on each side of the caret. */
const NEAR = 400;

const at = (text: string, i: number): string => text[i] ?? "";

const letterWay = (letter: string): Way => (RTL.test(letter) ? "rtl" : "ltr");

/** What a character is before its neighbors are looked at: a letter, a number (a sign can join a European one), or else. */
type Kind = "letter" | "european" | "arabic" | null;

/** The kind of every character, numbers together with the signs that belong to them. */
function kindsOf(text: string): Kind[] {
  let letter = "";
  const kinds = Array.from({ length: text.length }, (_, i): Kind => {
    const c = at(text, i);
    if (LETTER.test(c)) {
      letter = c;
      return "letter";
    }
    if (/[\u066b\u066c]/.test(c)) return "arabic"; // ٫ and ٬ are digits to the algorithm
    if (!DIGIT.test(c)) return null;
    return EUROPEAN_DIGIT.test(c) && !ARABIC.test(letter) ? "european" : "arabic";
  });
  for (let i = 1; i < text.length - 1; i++) {
    const before = kinds[i - 1] ?? null;
    if (kinds[i] || before === null || before === "letter" || before !== kinds[i + 1]) continue;
    const c = at(text, i);
    if (SEPARATOR.test(c) || (before === "european" && EUROPEAN_SEPARATOR.test(c)))
      kinds[i] = before;
  }
  // A run of signs joins the number before it or after it.
  const join = (i: number, from: number): void => {
    if (!kinds[i] && kinds[from] === "european" && NUMBER_SIGN.test(at(text, i)))
      kinds[i] = "european";
  };
  for (let i = 1; i < text.length; i++) join(i, i - 1);
  for (let i = text.length - 2; i >= 0; i--) join(i, i + 1);
  return kinds;
}

/** No more brackets than this are open at once; the rest of the line's stay unpaired (as in the Unicode algorithm). */
const MAX_OPEN = 63;

/** The partner of every opening bracket that has one. */
function pairsOf(text: string): Map<number, number> {
  const pairs = new Map<number, number>();
  const open: { readonly at: number; readonly kind: number }[] = [];
  for (let i = 0; i < text.length; i++) {
    const c = at(text, i);
    const opens = "([{".indexOf(c);
    if (opens >= 0) {
      if (open.length === MAX_OPEN) break;
      open.push({ at: i, kind: opens });
      continue;
    }
    const kind = ")]}".indexOf(c);
    if (kind < 0) continue;
    const partner = open.findLastIndex((o) => o.kind === kind);
    const start = open[partner]?.at;
    if (start === undefined) continue;
    pairs.set(start, i);
    open.length = partner;
  }
  return pairs;
}

/**
 * The way every character of a line of text is drawn (the Unicode bidirectional algorithm without isolates and
 * overrides): a letter has its own, a number runs left to right, a pair of brackets goes with the text it stands in,
 * anything else with the text on both sides when they agree, else with the block. Its cost grows with the line only.
 */
export function waysOf(text: string, base: Way): readonly Way[] {
  const kinds = kindsOf(text);
  /** What a character counts for among the signs around it: a number goes with the text it follows, an Arabic one is right to left. */
  let letter: Way = base;
  const pull = kinds.map((kind, i): Way | null => {
    if (kind === "letter") letter = letterWay(at(text, i));
    return kind === "arabic" ? "rtl" : kind && letter;
  });
  /** How many characters before each place go against the block, and how many with it. */
  const counts: (readonly [against: number, along: number])[] = [[0, 0]];
  for (const way of pull) {
    const [against, along] = counts.at(-1) ?? [0, 0];
    counts.push([against + (way && way !== base ? 1 : 0), along + (way === base ? 1 : 0)]);
  }
  const between = (from: number, to: number, which: 0 | 1): boolean =>
    (counts[to]?.[which] ?? 0) > (counts[from]?.[which] ?? 0);
  const pairs = pairsOf(text);
  const before: Way[] = [];
  let near: Way = base;
  for (let i = 0; i < text.length; i++) {
    const partner = pairs.get(i);
    if (partner !== undefined) {
      const along = between(i + 1, partner, 1);
      // Text against the block only: the brackets follow what stands before them.
      if (along || between(i + 1, partner, 0)) pull[i] = pull[partner] = along ? base : near;
    }
    before.push(near);
    near = pull[i] ?? near;
  }
  const ways: Way[] = [];
  let after: Way = base;
  for (let i = text.length - 1; i >= 0; i--) {
    const own = pull[i];
    if (own) ways[i] = kinds[i] === null || kinds[i] === "letter" ? own : "ltr";
    else ways[i] = before[i] === after ? after : base;
    after = own ?? after;
  }
  return ways;
}

/** The caret beside one character of a text node: at its start (`side` 1, the next one) or its end (-1, the last). */
function besideCharacter(node: Text, offset: number, side: -1 | 1, way: Way): Caret | null {
  const text = node.data;
  let from = offset;
  let to = offset;
  if (side < 0) while (from > 0 && CONTINUES.test(at(text, --from)));
  else while (to < text.length && CONTINUES.test(at(text, ++to)));
  if (from === to) return null;
  const range = node.ownerDocument.createRange();
  range.setStart(node, from);
  range.setEnd(node, to);
  const drawn = [...range.getClientRects()].filter((r) => r.height > 0); // geometry-ok: the engine's own caret box
  // Safari on a Mac adds an empty box where the line turns: that is the character before this one, not this one.
  const wide = drawn.filter((r) => r.width > 0);
  const boxes = wide.length > 0 ? wide : drawn;
  const box = side < 0 ? boxes.at(-1) : boxes[0];
  if (!box) return null;
  const x = side < 0 === (way === "ltr") ? box.right : box.left;
  return { left: x, right: x, top: box.top, bottom: box.bottom };
}

/**
 * Give `view.coordsAtPos` the caret's place at a change of direction in every browser (EC-POS-03, EC-BID-12). There a
 * position has two places on the line: the end of the character before it and the start of the one after it.
 * ProseMirror asks the browser for the boxes of an empty range; Safari answers with one of the two for both sides, or
 * with nothing (between "12" and "س"), which puts a menu in the corner of the window. The browser's answer is kept where
 * it has one; else the caret is taken from the box of the character next to it.
 */
export function repairCaretBoxes(view: EditorView): void {
  const native = view.coordsAtPos.bind(view); // geometry-ok: the engine's own caret box
  const repaired: typeof native = (pos, side = 1) => {
    const way = side < 0 ? -1 : 1;
    const caret = native(pos, side);
    const none = caret.top === 0 && caret.bottom === 0;
    const spot = textAt(view.domAtPos(pos, way));
    if (!spot) return caret;
    const { node, offset } = spot;
    const $pos = view.state.doc.resolve(pos);
    const from = Math.max(0, $pos.parentOffset - NEAR);
    const to = Math.min($pos.parent.content.size, $pos.parentOffset + NEAR);
    // One character per position: atoms inside the line count as one that is no letter.
    const text = $pos.parent.textBetween(from, to, null, "\ufffc");
    if (!none && !MIXES.test(text)) return caret;
    const base: Way =
      node.parentElement &&
      getComputedStyle(blockOf(node.parentElement, view.dom)).direction === "rtl"
        ? "rtl"
        : "ltr";
    const i = $pos.parentOffset - from;
    const ways = waysOf(text, base);
    const last = besideCharacter(node, offset, -1, ways[i - 1] ?? base);
    const next = besideCharacter(node, offset, 1, ways[i] ?? base);
    const here = way < 0 ? last : next;
    if (none) return here ?? last ?? next ?? caret;
    // One place, or two that the browser told apart: its answer stands.
    if (!last || !next || (Math.abs(last.left - next.left) < 1 && last.top === next.top))
      return caret;
    const other = native(pos, -way);
    return other.left === caret.left && other.top === caret.top ? (here ?? caret) : caret;
  };
  view.coordsAtPos = repaired; // geometry-ok: the engine's own caret box
}

/** The place in the text a DOM position means: between two nodes it is the end of the first or the start of the second. */
function textAt({
  node,
  offset,
}: {
  node: Node;
  offset: number;
}): { node: Text; offset: number } | null {
  if (isText(node)) return { node, offset };
  let before: Node | null = node.childNodes[offset - 1] ?? null;
  while (before && !isText(before)) before = before.lastChild;
  if (before) return { node: before, offset: before.data.length };
  let after: Node | null = node.childNodes[offset] ?? null;
  while (after && !isText(after)) after = after.firstChild;
  return after && { node: after, offset: 0 };
}

const isText = (node: Node): node is Text => node.nodeType === 3;

/** The block a mark's element stands in (a mark may carry a direction of its own). */
function blockOf(el: Element, root: Element): Element {
  let at = el;
  while (at.parentElement && at !== root && getComputedStyle(at).display.startsWith("inline"))
    at = at.parentElement;
  return at;
}
