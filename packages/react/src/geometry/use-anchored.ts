import type { VirtualElement } from "@floating-ui/dom";
import {
  autoUpdate,
  computePosition,
  flip,
  offset,
  type Placement,
  shift,
  size,
} from "@floating-ui/dom";
import { useLayoutEffect, useState } from "react";

function toolbarInset(floating: HTMLElement): number {
  const root = floating.closest(".muharrir-root");
  const toolbar = root?.querySelector(".muharrir-mobile-toolbar");
  const win = root?.ownerDocument.defaultView;
  if (!toolbar || !win || toolbar.closest(".muharrir-root") !== root) return 0;
  const rect = toolbar.getBoundingClientRect();
  if (rect.height === 0) return 0;
  // Floating UI already clips to the visual viewport: reserve only the dock inside that viewport.
  const bottom = win.visualViewport
    ? win.visualViewport.height + win.visualViewport.offsetTop
    : win.innerHeight;
  return Math.max(0, bottom - rect.top);
}

function observeToolbar(floating: HTMLElement, update: () => void): () => void {
  const root = floating.closest(".muharrir-root");
  if (!root) return () => undefined;
  let toolbar: Element | null = null;
  const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
  const refresh = (): void => {
    const next = root.querySelector(".muharrir-mobile-toolbar");
    if (next !== toolbar) {
      resize?.disconnect();
      toolbar = next;
      if (toolbar) resize?.observe(toolbar);
    }
    update();
  };
  // The lazy toolbar can mount after an already positioned menu; a sibling mount is not an anchor resize.
  const mutation = new MutationObserver(refresh);
  mutation.observe(root, { childList: true });
  refresh();
  return () => {
    mutation.disconnect();
    resize?.disconnect();
  };
}

/** Options for {@link useAnchored}. */
export interface AnchoredOptions {
  readonly placement?: Placement;
  /** Distance (px) from the anchor; a function may keep a different one on each side (stable identity, please). */
  readonly offset?: number | ((placement: Placement) => number);
  readonly padding?: number;
  /** Match the floating width to the anchor (menus). */
  readonly matchWidth?: boolean;
  /**
   * Keep it inside the anchor's scrolling box, not only the window: an app's bar above the scroller must not be
   * covered by a control of a block scrolled under it (the block handle).
   */
  readonly withinScroller?: boolean;
  /** Never drawn over its anchor (words being typed or edited): with little room it gets shorter and scrolls. */
  readonly beside?: boolean;
  /** Not drawn while its anchor is scrolled out of the window (else it waits at the edge). */
  readonly hideAway?: boolean;
}

/** The nearest ancestor of `el` that scrolls vertically, or `null`. */
function scrollerOf(el: Element): Element | null {
  const win = el.ownerDocument.defaultView;
  for (let at = el.parentElement; at; at = at.parentElement) {
    const y = win?.getComputedStyle(at).overflowY ?? "";
    if (y === "auto" || y === "scroll") return at;
  }
  return null;
}

/** Result: where the floating element ended up. */
export interface Anchored {
  readonly x: number;
  readonly y: number;
  readonly placement: Placement;
  readonly ready: boolean;
  /** The anchor's element left the document: the overlay is hidden, and one that can be dismissed should be. */
  readonly detached?: boolean;
}

/**
 * Position a floating element against an anchor (element or virtual element) BEFORE first paint
 * (`useLayoutEffect`), then keep it in place on scroll/resize. Placements are logical (`bottom-start`):
 * they resolve against the floating element's own `dir`.
 */
export function useAnchored(
  anchor: Element | VirtualElement | null,
  floating: HTMLElement | null,
  options: AnchoredOptions = {},
): Anchored {
  const [state, setState] = useState<Anchored>({
    x: 0,
    y: 0,
    placement: options.placement ?? "bottom-start",
    ready: false,
  });
  const {
    placement = "bottom-start",
    offset: gap = 6,
    padding = 8,
    matchWidth = false,
    withinScroller = false,
    beside = false,
    hideAway = false,
  } = options;
  useLayoutEffect(() => {
    const el = floating;
    if (!anchor || !el) return;
    const update = (): void => {
      // An anchor whose element left the document measures as a box at the window's corner: never draw there. The
      // overlay stays hidden (not ready) until its anchor is back in the document.
      const ctxEl = "getAttribute" in anchor ? anchor : anchor.contextElement;
      if (ctxEl && !ctxEl.isConnected) {
        setState((s) => (s.ready || !s.detached ? { ...s, ready: false, detached: true } : s));
        return;
      }
      const scroller = withinScroller && ctxEl ? scrollerOf(ctxEl) : null;
      // The page names its sticky header and footer with `scroll-padding` (EC-OVL-08, as the caret scroll reads it).
      const page = el.ownerDocument.defaultView?.getComputedStyle(el.ownerDocument.documentElement);
      const clipPadding = {
        top: Math.max(padding, Number.parseFloat(page?.scrollPaddingTop ?? "") || 0),
        right: padding,
        bottom:
          Math.max(padding, Number.parseFloat(page?.scrollPaddingBottom ?? "") || 0) +
          toolbarInset(el),
        left: padding,
      };
      const fit = size({
        padding: clipPadding,
        apply({ rects, elements, availableHeight }) {
          if (matchWidth) elements.floating.style.minInlineSize = `${rects.reference.width}px`;
          // A list may ask for less than there is (`--muharrir-menu-max`): a long one scrolls near the hand.
          elements.floating.style.maxBlockSize = `min(${Math.max(beside ? 96 : 160, availableHeight)}px, var(--muharrir-menu-max, 100vh))`;
        },
      });
      void computePosition(anchor, el, {
        placement,
        strategy: "fixed",
        middleware: [
          offset(typeof gap === "number" ? gap : (at) => gap(at.placement)),
          flip({ padding: clipPadding }),
          // Sized before it is shifted, the room is what its own side has, not the whole window.
          ...(beside ? [fit] : []),
          shift({ padding: clipPadding, crossAxis: true }),
          // Only up and down: beside the text a control may hang outside the box that scrolls.
          ...(scroller ? [shift({ padding: clipPadding, boundary: scroller })] : []),
          ...(beside ? [] : [fit]),
        ],
      }).then((pos) => {
        const at = hideAway ? anchor.getBoundingClientRect() : null;
        const end = (page && el.ownerDocument.defaultView?.innerHeight) ?? 0;
        const ready = !at || (at.bottom > 0 && at.top < end - clipPadding.bottom);
        setState({ x: pos.x, y: pos.y, placement: pos.placement, ready, detached: false });
      });
    };
    update();
    const stop = autoUpdate(anchor, el, update, { animationFrame: false });
    const stopToolbar = observeToolbar(el, update);
    return () => {
      stop();
      stopToolbar();
    };
  }, [anchor, floating, placement, gap, padding, matchWidth, withinScroller, beside, hideAway]);
  return state;
}
