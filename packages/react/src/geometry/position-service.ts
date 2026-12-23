import type { VirtualElement } from "@floating-ui/dom";

/** A rectangle in viewport coordinates. */
export interface ViewportRect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly width: number;
  readonly height: number;
}

/** The slice of a ProseMirror view the service needs (so it stays testable and engine-agnostic). */
export interface ViewLike {
  readonly dom: HTMLElement;
  readonly state: { readonly doc: { readonly content: { readonly size: number } } };
  coordsAtPos(
    pos: number,
    side?: number,
  ): { left: number; right: number; top: number; bottom: number };
  domAtPos(pos: number, side?: number): { node: Node; offset: number };
}

const toRect = (l: number, t: number, r: number, b: number): ViewportRect => ({
  left: l,
  top: t,
  right: r,
  bottom: b,
  width: r - l,
  height: b - t,
});

/** One module owns geometry: nobody else calls layout-measurement APIs (lint-enforced). */
export interface PositionService {
  /** Caret rectangle for a document position (empty blocks and atoms handled by the engine). */
  caretRect(pos: number, side?: -1 | 1): ViewportRect;
  /** One rect per visual line of the range. */
  selectionRects(from: number, to: number): readonly ViewportRect[];
  /** The rect overlays should anchor to: the first line of the selection (not the bounding-box center). */
  anchorRect(from: number, to: number, which?: "first-line" | "last-line" | "union"): ViewportRect;
  /** A Floating UI virtual element tracking a document range (re-measured on every call). */
  anchorFor(from: number, to: number, which?: "first-line" | "last-line" | "union"): VirtualElement;
  /** Effective direction of the block containing `pos` (computed style, not `document.dir`). */
  directionAt(pos: number): "ltr" | "rtl";
  /** Device-pixel snapped coordinate for 1px lines. */
  snap(value: number): number;
}

/** Create the service for a view. */
export function createPositionService(getView: () => ViewLike | null): PositionService {
  const view = (): ViewLike => {
    const v = getView();
    if (!v) throw new Error("PositionService: the editor view is not mounted.");
    return v;
  };
  const clamp = (v: ViewLike, pos: number): number =>
    Math.max(0, Math.min(v.state.doc.content.size, pos));
  const rects = (from: number, to: number): ViewportRect[] => {
    const v = view();
    const a = clamp(v, from);
    const b = clamp(v, to);
    if (a === b) {
      const c = v.coordsAtPos(a);
      return [toRect(c.left, c.top, c.right, c.bottom)];
    }
    const doc = v.dom.ownerDocument;
    const range = doc.createRange();
    const start = v.domAtPos(a);
    const end = v.domAtPos(b);
    range.setStart(start.node, start.offset);
    range.setEnd(end.node, end.offset);
    const list = [...range.getClientRects()]
      .filter((r) => r.width > 0 || r.height > 0)
      .map((r) => toRect(r.left, r.top, r.right, r.bottom));
    if (list.length > 0) return list;
    const c = v.coordsAtPos(a);
    return [toRect(c.left, c.top, c.right, c.bottom)];
  };
  const service: PositionService = {
    caretRect(pos, side = 1) {
      const v = view();
      const c = v.coordsAtPos(clamp(v, pos), side);
      return toRect(c.left, c.top, c.right, c.bottom);
    },
    selectionRects: rects,
    anchorRect(from, to, which = "first-line") {
      const list = rects(from, to);
      const first = list[0] as ViewportRect;
      const last = list[list.length - 1] as ViewportRect;
      if (which === "first-line") return first;
      if (which === "last-line") return last;
      return toRect(
        Math.min(...list.map((r) => r.left)),
        Math.min(...list.map((r) => r.top)),
        Math.max(...list.map((r) => r.right)),
        Math.max(...list.map((r) => r.bottom)),
      );
    },
    anchorFor(from, to, which) {
      const v = view();
      return {
        contextElement: v.dom,
        getBoundingClientRect: () => {
          const r = service.anchorRect(from, to, which);
          return { ...r, x: r.left, y: r.top };
        },
        getClientRects: () =>
          rects(from, to).map((r) => ({
            ...r,
            x: r.left,
            y: r.top,
            toJSON: () => r,
          })) as unknown as DOMRectList,
      };
    },
    directionAt(pos) {
      const v = view();
      const { node } = v.domAtPos(clamp(v, pos));
      const el = node.nodeType === 1 ? (node as Element) : node.parentElement;
      return el && getComputedStyle(el).direction === "rtl" ? "rtl" : "ltr";
    },
    snap(value) {
      const dpr = view().dom.ownerDocument.defaultView?.devicePixelRatio ?? 1;
      return Math.round(value * dpr) / dpr;
    },
  };
  return service;
}
