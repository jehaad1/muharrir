import { repairCaretBoxes } from "./bidi-caret.ts";
import type { EditorView } from "./pm.ts";

/** The room the host keeps free around the caret: a sticky header on top, a docked toolbar and the keyboard below. */
export interface CaretMargin {
  readonly top: number;
  readonly bottom: number;
}

/** A box in viewport coordinates. */
interface Box {
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
}

/** The gap kept between the caret and the edge of whatever scrolls. */
const GAP = 5;

/** The views already taken over (mounting twice must not stack two holds that undo each other's scrolling). */
// module-state-ok: keyed by view, holds nothing alive
const installed = new WeakSet<EditorView>();

const SCROLLS = /auto|scroll|overlay/;

/** A length of a `scroll-padding-*` property in px (`auto` and anything unparsable is 0). */
const padding = (style: CSSStyleDeclaration, side: "top" | "bottom"): number => {
  const v = Number.parseFloat(style.getPropertyValue(`scroll-padding-${side}`));
  return Number.isFinite(v) ? v : 0;
};

/**
 * Take over "scroll the selection into view" from ProseMirror (EC-BHV-21). The caret scrolls only when it leaves the
 * safe area of a scroller, by the least amount that brings it back, and never to the middle: typing never makes the
 * page jump. Every scrolling ancestor is handled in turn, innermost first (a table's wrapper, a panel, the page). A
 * scroller's safe area is its box less a small gap and its own CSS `scroll-padding` (the standard way for a page to name
 * the height of its sticky header); the page's also less the host's {@link CaretMargin} (docked toolbar, keyboard).
 * Fetched after mount: until it arrives ProseMirror's own scrolling (a 5 px gap) is in force.
 */
export function installCaretScroll(view: EditorView, margin: () => CaretMargin): void {
  if (installed.has(view)) return;
  installed.add(view);
  repairCaretBoxes(view);
  const release = holdNativeScroll(view);
  view.setProps({
    handleScrollToSelection(v) {
      release(); // the selection is synced: from here the scrolling is ours, not the browser's
      scrollCaretIntoView(v, margin());
      return true;
    },
  });
}

function scrollCaretIntoView(view: EditorView, margin: CaretMargin): void {
  const win = view.dom.ownerDocument.defaultView;
  if (!win) return;
  const sel = view.state.selection;
  const node = "node" in sel ? view.nodeDOM(sel.from) : null;
  const caret = (): Box => {
    if (node instanceof win.HTMLElement) return node.getBoundingClientRect(); // geometry-ok: scrolling the caret into view needs the scrollers' own boxes
    const c = view.coordsAtPos(sel.head); // geometry-ok: scrolling the caret into view needs the scrollers' own boxes
    return { top: c.top, bottom: c.bottom, left: c.left, right: c.right };
  };
  const root = view.dom.ownerDocument.documentElement;
  for (let el: Element | null = view.dom.parentElement; el; el = el.parentElement) {
    const style = win.getComputedStyle(el);
    if (style.position === "fixed") return; // a fixed box does not move with the page
    if (el === root) break;
    const y = SCROLLS.test(style.overflowY) && el.scrollHeight > el.clientHeight; // geometry-ok: scrolling the caret into view needs the scrollers' own boxes
    const x = SCROLLS.test(style.overflowX) && el.scrollWidth > el.clientWidth; // geometry-ok: scrolling the caret into view needs the scrollers' own boxes
    if (!x && !y) continue;
    const r = el.getBoundingClientRect(); // geometry-ok: scrolling the caret into view needs the scrollers' own boxes
    const top = r.top + el.clientTop;
    const left = r.left + el.clientLeft;
    const safe: Box = {
      top: top + GAP + padding(style, "top"),
      bottom: top + el.clientHeight - GAP - padding(style, "bottom"), // geometry-ok: scrolling the caret into view needs the scrollers' own boxes
      left: left + GAP,
      right: left + el.clientWidth - GAP, // geometry-ok: scrolling the caret into view needs the scrollers' own boxes
    };
    const [dx, dy] = delta(caret(), safe);
    if ((y && dy) || (x && dx))
      el.scrollBy({ left: x ? dx : 0, top: y ? dy : 0, behavior: "instant" });
  }
  const rootStyle = win.getComputedStyle(root);
  const safe: Box = {
    top: Math.max(margin.top, GAP) + padding(rootStyle, "top"),
    bottom: win.innerHeight - Math.max(margin.bottom, GAP) - padding(rootStyle, "bottom"),
    left: GAP,
    right: win.innerWidth - GAP,
  };
  const [dx, dy] = delta(caret(), safe);
  if (dx || dy) win.scrollBy({ left: dx, top: dy, behavior: "instant" });
}

/** How far to scroll (right, down) so `caret` is inside `safe`: zero when it already is. A tall caret keeps its top. */
function delta(caret: Box, safe: Box): readonly [number, number] {
  let dy = 0;
  if (caret.top < safe.top) dy = caret.top - safe.top;
  else if (caret.bottom > safe.bottom)
    dy = Math.min(caret.bottom - safe.bottom, caret.top - safe.top);
  let dx = 0;
  if (caret.left < safe.left) dx = caret.left - safe.left;
  else if (caret.right > safe.right)
    dx = Math.min(caret.right - safe.right, caret.left - safe.left);
  return [whole(dx), whole(dy)];
}

/** Whole pixels, away from zero: Safari drops the fraction of a scroll position, and the caret stayed that much short. */
const whole = (n: number): number => (n < 0 ? Math.floor(n) : Math.ceil(n));

const NAVIGATION = /^(Arrow(Up|Down|Left|Right)|Page(Up|Down)|Home|End)$/;
/** How long after a navigation key the browser's own scrolling is held back. */
const HOLD_MS = 300;

/**
 * Chromium recenters the page when a navigation key moves the caret out of view, and ignores `scroll-padding` while
 * doing it. Moving the caret by key therefore holds every scroller where it was until ProseMirror has synced the new
 * selection, whose scroll (above) then brings the caret back by the least amount. Only scrolls that happen straight
 * after a navigation key are held; the listener lives for those few milliseconds only. Safari recenters too, but tells
 * of the scroll only after the selection was synced: the release therefore puts back what has moved by then.
 */
function holdNativeScroll(view: EditorView): () => void {
  const dom = view.dom;
  const doc = dom.ownerDocument;
  const win = doc.defaultView;
  let stop: (() => void) | null = null;
  let putBack: (() => void) | null = null;
  if (!win) return () => undefined;
  dom.addEventListener(
    "keydown",
    (event) => {
      if (!NAVIGATION.test(event.key)) return;
      stop?.();
      const held = new Map<EventTarget, readonly [number, number]>();
      held.set(doc, [win.scrollX, win.scrollY]);
      for (let el = dom.parentElement; el; el = el.parentElement)
        if (scrolls(el)) held.set(el, [el.scrollLeft, el.scrollTop]);
      let restoring = false;
      const restore = (at: EventTarget): void => {
        const was = held.get(at);
        if (!was) return;
        const el = at instanceof win.Element ? at : null;
        const x = el ? el.scrollLeft : win.scrollX;
        const y = el ? el.scrollTop : win.scrollY;
        if (x !== was[0] || y !== was[1])
          (el ?? win).scrollTo({ left: was[0], top: was[1], behavior: "instant" });
      };
      const onScroll = (e: Event): void => {
        if (restoring) return;
        const at = e.target === doc.documentElement ? doc : e.target;
        if (!at || !held.has(at)) return;
        restoring = true;
        restore(at);
        win.requestAnimationFrame(() => {
          restoring = false;
        });
      };
      const timer = win.setTimeout(() => stop?.(), HOLD_MS);
      doc.addEventListener("scroll", onScroll, { capture: true, passive: true });
      putBack = () => {
        for (const at of held.keys()) restore(at);
      };
      stop = () => {
        win.clearTimeout(timer);
        doc.removeEventListener("scroll", onScroll, { capture: true });
        stop = null;
        putBack = null;
      };
    },
    { capture: true, passive: true },
  );
  return () => {
    putBack?.();
    stop?.();
  };
}

/** Is `el` a box that scrolls (or is scrolled)? */
const scrolls = (el: Element): boolean =>
  el.scrollTop > 0 || el.scrollLeft > 0 || el.scrollHeight > el.clientHeight; // geometry-ok: the scrollers' own boxes
