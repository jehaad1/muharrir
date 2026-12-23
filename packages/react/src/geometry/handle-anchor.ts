import type { VirtualElement } from "@floating-ui/dom";

/** Block types that draw a marker (bullet, number, checkbox) in the list's own padding, left of the item. */
// module-state-ok: immutable constant
const LIST_ITEMS: ReadonlySet<string> = new Set(["listItem", "taskItem"]);

/** A box shorter than this is not a line of text a person reads. */
const MIN_LINE = 6;

/** Taller than this and the handle is centered on the first line, not the whole block. */
const MAX_LINE = 56;

interface Box {
  readonly top: number;
  readonly height: number;
}

/** An element drawn as a 1px clipped box (the usual screen-reader-only pattern). */
function visuallyHidden(el: HTMLElement | null): boolean {
  if (!el) return false;
  const cs = el.ownerDocument.defaultView?.getComputedStyle(el);
  if (cs?.position !== "absolute") return false;
  return (
    cs.clip.startsWith("rect(0") ||
    Number.parseFloat(cs.width) <= 1 ||
    Number.parseFloat(cs.height) <= 1
  );
}

/** The box of the first rendered line of text in `el`, or `null` when it has none (an empty block, an image). */
function firstLine(el: HTMLElement): Box | null {
  const doc = el.ownerDocument;
  const walker = doc.createTreeWalker(el, 4 /* NodeFilter.SHOW_TEXT */);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.nodeValue ?? "";
    if (text.trim() === "") continue;
    // A visually hidden label (the checkbox's name for a screen reader) lives in a clipped 1px box, but a range over its
    // text still reports a full line, somewhere else: it is not the line being read.
    if (visuallyHidden(node.parentElement)) continue;
    const range = doc.createRange();
    const at = text.search(/\S/);
    range.setStart(node, at);
    range.setEnd(node, at + 1);
    const rect = range.getClientRects()[0];
    range.detach();
    if (rect && rect.height >= MIN_LINE) return { top: rect.top, height: rect.height };
  }
  return null;
}

/** One line of an empty block: its box, capped at the line height so a tall empty block does not drag the handle down. */
function emptyLine(el: HTMLElement): Box {
  const r = el.getBoundingClientRect();
  const line = Number.parseFloat(
    el.ownerDocument.defaultView?.getComputedStyle(el).lineHeight ?? "",
  );
  const height =
    Number.isFinite(line) && line > 0 ? Math.min(line, r.height) : Math.min(r.height, MAX_LINE);
  return { top: r.top, height: Math.max(height, 1) };
}

/**
 * Where the block handle sits for the hovered block: its x is the block's own start edge (for a list item, the edge of
 * the list, left of the marker, so every item's handle lines up and never lands on its bullet), and its y is the first
 * line of the block, so a heading, a quote and a task item all get the handle centered on the line the person reads, not
 * on the box around it. On a touch screen x is the text column's start for every block (one column, clear of markers). Measured when asked, so it follows scroll and resize. Pair it with a centered placement
 * (`left` / `right`).
 */
export function handleAnchor(el: HTMLElement, type: string, rtl: boolean): VirtualElement {
  return {
    contextElement: el,
    getBoundingClientRect: () => {
      const edgeEl =
        LIST_ITEMS.has(type) && /^(UL|OL)$/.test(el.parentElement?.tagName ?? "")
          ? el.parentElement
          : el;
      const edge = (edgeEl ?? el).getBoundingClientRect();
      let x = rtl ? edge.right : edge.left;
      // On a touch screen there is no hover to say which block a handle belongs to, and a narrow page leaves no room
      // beside a list's markers: every handle sits in one column, at the start of the text column itself.
      const win = el.ownerDocument.defaultView;
      if (win?.matchMedia?.("(pointer: coarse)").matches) {
        const prose = el.closest<HTMLElement>(".ProseMirror");
        if (prose) {
          const box = prose.getBoundingClientRect();
          const cs = win.getComputedStyle(prose);
          x = rtl
            ? box.right - (Number.parseFloat(cs.paddingRight) || 0)
            : box.left + (Number.parseFloat(cs.paddingLeft) || 0);
        }
      }
      const line = firstLine(el) ?? emptyLine(el);
      return {
        x,
        y: line.top,
        width: 0,
        height: line.height,
        top: line.top,
        bottom: line.top + line.height,
        left: x,
        right: x,
        toJSON: () => ({}),
      } as DOMRect;
    },
  };
}

/** What the handle needs of a block: where it starts and what it is. */
export interface HandleCandidate {
  readonly pos: number;
  readonly node: { readonly type: { readonly name: string } };
}

/**
 * The block a hover belongs to. The innermost block under the pointer is the paragraph inside a list item (or a quote,
 * or a callout), but the thing a person moves is the item (with everything nested under it), so a paragraph that is the
 * first child of one stands for it. A later paragraph of a multi-paragraph item stays itself. Anything inside a table
 * stands for the table.
 */
export function pickHandleTarget<T extends HandleCandidate>(chain: readonly T[]): T | undefined {
  // The words of a cell are not blocks a person moves on their own: inside a table the table is (its own grips move
  // rows and columns), and its handle sits clear of those grips.
  const table = chain.find((entry) => entry.node.type.name === "table");
  if (table) return table;
  const first = chain[0];
  const next = chain[1];
  if (!first || !next) return first;
  return STANDS_FOR_PARENT.has(next.node.type.name) && next.pos + 1 === first.pos ? next : first;
}

/**
 * Blocks whose first paragraph is the block itself to a person: a list or task item, a quote, a callout. Hovering that
 * paragraph shows the handle of the whole block (at its own edge, clear of its bar or icon), and dragging moves it whole.
 */
// module-state-ok: immutable constant
const STANDS_FOR_PARENT: ReadonlySet<string> = new Set([
  "listItem",
  "taskItem",
  "blockquote",
  "callout",
]);

/** How much of the handle fits beside a block: the whole row ("+" and grip), the grip alone, or nothing. */
export type HandleFit = "row" | "grip" | "none";

/** Air (px) between the handle and the edge of the window or of the scrolling box. */
// module-state-ok: immutable geometry constant
export const HANDLE_EDGE = 4;

/**
 * What fits between a block's start edge and the edge of the editor's box, or of the window when that box has no margin. The
 * handle has a place of its own beside the text or it is not drawn at all: pushed back inside a narrow window it would
 * lie on the first words of the line (EC-HND-03).
 *
 * @example handleFit(anchor, el, 8, rtl)
 * @since 1.0.0
 */
export function handleFit(
  anchor: { getBoundingClientRect(): { readonly left: number; readonly right: number } },
  el: Element,
  gap: number,
  rtl: boolean,
): HandleFit {
  const win = el.ownerDocument.defaultView;
  if (!win) return "row";
  const start = anchor.getBoundingClientRect();
  const size =
    Number.parseFloat(win.getComputedStyle(el).getPropertyValue("--muharrir-handle-size")) || 24;
  const fits = (left: number, right: number): HandleFit => {
    const free = (rtl ? right - start.right : start.left - left) - gap - HANDLE_EDGE;
    return free >= size * 2 ? "row" : free >= size ? "grip" : "none";
  };
  const width = win.document.documentElement.clientWidth || win.innerWidth;
  const body = el.closest(".muharrir-editor-body")?.getBoundingClientRect();
  const inside = body ? fits(Math.max(0, body.left), Math.min(width, body.right)) : "none";
  // Text set flush with its column leaves no margin inside the editor: the handle hangs in the page beside it.
  return inside === "none" ? fits(0, width) : inside;
}
