import { useEffect, useMemo, useState, useSyncExternalStore } from "react";

/** The visual viewport as UI docked to the screen edge needs it (`docs/internals/geometry.md §Mobile keyboard / pinch zoom`). */
export interface ViewportState {
  /** Pixels at the bottom of the layout viewport covered by the on-screen keyboard (0 when none or zoomed). */
  readonly keyboardInset: number;
  /** Pinch-zoom scale (1 = none). Above 1, hover UI and drag handles stand down. */
  readonly scale: number;
  /** Visual height in CSS px. */
  readonly height: number;
}

/** Server / no-`visualViewport` fallback: nothing covered, not zoomed. */
export const NO_VIEWPORT: ViewportState = { keyboardInset: 0, scale: 1, height: 0 };

/** Read the visual viewport of `win` (rounded: sub-pixel jitter must not re-render docked UI). */
export function readViewport(win: Window): ViewportState {
  const vv = win.visualViewport;
  if (!vv) return { ...NO_VIEWPORT, height: win.innerHeight };
  const scale = Math.round(vv.scale * 100) / 100;
  const covered = win.innerHeight - vv.height - vv.offsetTop;
  return {
    keyboardInset: scale > 1 ? 0 : Math.max(0, Math.round(covered)),
    scale,
    height: Math.round(vv.height),
  };
}

const same = (a: ViewportState, b: ViewportState): boolean =>
  a.keyboardInset === b.keyboardInset && a.scale === b.scale && a.height === b.height;

/** A subscribable, snapshot-stable store over `visualViewport` (resize + scroll) and the window's own resize. */
export function createViewportStore(win: Window): {
  get(): ViewportState;
  subscribe(cb: () => void): () => void;
} {
  let current = readViewport(win);
  return {
    get() {
      const next = readViewport(win);
      if (!same(current, next)) current = next;
      return current;
    },
    subscribe(cb) {
      const vv = win.visualViewport;
      vv?.addEventListener("resize", cb);
      vv?.addEventListener("scroll", cb);
      win.addEventListener("resize", cb);
      win.addEventListener("orientationchange", cb);
      return () => {
        vv?.removeEventListener("resize", cb);
        vv?.removeEventListener("scroll", cb);
        win.removeEventListener("resize", cb);
        win.removeEventListener("orientationchange", cb);
      };
    },
  };
}

/** The visual viewport of the document `el` lives in (re-renders only when inset / scale / height change). */
export function useViewport(win: Window | null | undefined): ViewportState {
  const store = useMemo(() => (win ? createViewportStore(win) : null), [win]);
  return useSyncExternalStore(
    (cb) => store?.subscribe(cb) ?? (() => undefined),
    () => store?.get() ?? NO_VIEWPORT,
    () => NO_VIEWPORT,
  );
}

/** Border-box height of an element, kept current with a `ResizeObserver` (0 until measured). */
export function useBlockSize(el: Element | null): number {
  const [size, setSize] = useState(0);
  useEffect(() => {
    if (!el) return;
    const read = (): void => setSize(Math.round(el.getBoundingClientRect().height));
    read();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => observer.disconnect();
  }, [el]);
  return size;
}

/** Rendered block size of an element in pixels (the only place a gesture reads a box: docs/internals/geometry.md). */
export function blockSizeOf(el: Element | null): number {
  return el ? Math.max(1, el.getBoundingClientRect().height) : 1;
}

/**
 * Whether `el` is within `screens` viewport heights above or below the visible area (used to decide that an off-screen
 * nested editor may be unmounted without the observer mounting it again).
 */
export function isNearViewport(el: Element, screens: number): boolean {
  const view = el.ownerDocument.defaultView;
  if (!view) return false;
  const r = el.getBoundingClientRect();
  return r.bottom > -view.innerHeight * screens && r.top < view.innerHeight * (screens + 1);
}
