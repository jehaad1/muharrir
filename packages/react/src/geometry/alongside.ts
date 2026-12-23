import type { VirtualElement } from "@floating-ui/dom";

/**
 * An anchor that also spans the vertical extent of another overlay that stays up beside it (the selection toolbar
 * next to the link popover): a popover placed above or below clears both, and keeps the anchor's own horizontal place.
 * Geometry lives here (docs/internals/geometry.md); only the lazily loaded popover imports it.
 */
export function alongside(anchor: VirtualElement, other: () => Element | null): VirtualElement {
  return {
    ...anchor,
    getBoundingClientRect: () => {
      const r = anchor.getBoundingClientRect();
      const b = other()?.getBoundingClientRect();
      if (!b) return r;
      const top = Math.min(r.top, b.top);
      const bottom = Math.max(r.bottom, b.bottom);
      return { ...r, top, bottom, y: top, height: bottom - top };
    },
  };
}
