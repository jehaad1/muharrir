import { type RefObject, useLayoutEffect, useState } from "react";

/** What a toolbar child is, for fitting: a collapsible button, a menu that always stays, or a divider. */
export type FitKind = "item" | "menu" | "sep";

// module-state-ok: an empty set that is never mutated (a stable "nothing hidden" value for React state)
const NONE: ReadonlySet<number> = new Set();
/** The "more" button is 44px wide (a touch target) until it has been measured once. */
const MORE_GUESS = 44;

interface Node {
  readonly index: number;
  readonly kind: FitKind;
  readonly width: number;
}

/**
 * Which toolbar children do not fit (EC-TBL-OVF): a toolbar never wraps. Children carry `data-fit="<index>"` and
 * `data-fit-kind`; the ones that do not fit, taken from the end, go into the "more" menu, and a divider never leads,
 * trails or doubles up. Hidden children stay in the DOM (absolutely positioned, invisible) so they can be measured.
 * Returns the set of hidden child indexes (items and dividers).
 */
export function useToolbarFit(
  ref: RefObject<HTMLElement | null>,
  signature: string,
): ReadonlySet<number> {
  const [hidden, setHidden] = useState<ReadonlySet<number>>(NONE);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `signature` re-observes the children when the item list changes
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    let key = "";
    const run = (): void => {
      const next = fitChildren(root);
      const joined = [...next].join(",");
      if (joined === key) return;
      key = joined;
      setHidden(next.size === 0 ? NONE : next);
    };
    run();
    if (typeof ResizeObserver === "undefined") return; // no layout engine (server, jsdom): nothing collapses
    const watch = new ResizeObserver(run);
    watch.observe(root);
    for (const el of root.querySelectorAll("[data-fit]")) watch.observe(el);
    return () => watch.disconnect();
    // `signature` changes when the item list, language or direction does: the children are observed afresh.
  }, [ref, signature]);
  return hidden;
}

function fitChildren(root: HTMLElement): Set<number> {
  // geometry-ok: the toolbar's own box and its children's boxes decide what collapses.
  const style = getComputedStyle(root);
  const pad =
    (Number.parseFloat(style.paddingInlineStart) || 0) +
    (Number.parseFloat(style.paddingInlineEnd) || 0);
  const gap = Number.parseFloat(style.columnGap) || 0;
  const available = root.clientWidth - pad; // geometry-ok: the toolbar's inner width
  if (available <= 0) return new Set(); // not laid out (hidden, or no layout engine): never collapse blind
  const nodes: Node[] = [];
  let extras = 0;
  let extraCount = 0;
  let more = MORE_GUESS;
  for (const child of root.children) {
    const el = child as HTMLElement;
    const own = getComputedStyle(el);
    const width =
      el.getBoundingClientRect().width + // geometry-ok: the child's own width, plus its margins (a divider has them)
      (Number.parseFloat(own.marginInlineStart) || 0) +
      (Number.parseFloat(own.marginInlineEnd) || 0);
    if (el.dataset["fit"] !== undefined)
      nodes.push({
        index: Number(el.dataset["fit"]),
        kind: (el.dataset["fitKind"] as FitKind | undefined) ?? "item",
        width,
      });
    else if (el.dataset["fitMore"] !== undefined) more = width > 0 ? width : more;
    else {
      extras += width;
      extraCount += 1;
    }
  }
  const width = (gone: ReadonlySet<number>, withMore: boolean): number => {
    const shown = nodes.filter((n) => !gone.has(n.index));
    const count = shown.length + extraCount + (withMore ? 1 : 0);
    const sum = shown.reduce((a, n) => a + n.width, 0) + extras + (withMore ? more : 0);
    return sum + Math.max(0, count - 1) * gap;
  };
  const tidy = (gone: Set<number>): Set<number> => {
    // A divider needs a visible button before and after it.
    const order = nodes.filter((n) => !gone.has(n.index) || n.kind === "sep");
    for (let at = 0; at < order.length; at++) {
      const here = order[at];
      if (here?.kind !== "sep") continue;
      const before = order.slice(0, at).some((n) => n.kind !== "sep" && !gone.has(n.index));
      const after = order.slice(at + 1).some((n) => n.kind !== "sep" && !gone.has(n.index));
      const prev = order[at - 1];
      const double = prev?.kind === "sep" && !gone.has(prev.index);
      if (!before || !after || double) gone.add(here.index);
    }
    return gone;
  };
  let gone = tidy(new Set());
  if (width(gone, false) <= available) return gone;
  const collapsible = nodes.filter((n) => n.kind === "item").reverse();
  for (const n of collapsible) {
    gone.add(n.index);
    gone = tidy(gone);
    if (width(gone, true) <= available) break;
  }
  return gone;
}
