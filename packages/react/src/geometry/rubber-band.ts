import type { MuharrirEditor } from "@muharrir/core";
import { autoscrollStep, rectOf, scrollParent } from "./autoscroll.ts";

// module-state-ok: immutable thresholds (docs/internals/behaviors.md §5: click-vs-drag 4 px)
const THRESHOLD = 4;

/**
 * Rubber-band block selection (docs/internals/behaviors.md §5): pressing in the page margin and dragging selects the top-level blocks
 * the rectangle touches. A press without drag puts the caret in the nearest block (never leaves the margin inert).
 * Returns a disposer.
 */
export function attachRubberBand(
  editor: MuharrirEditor,
  body: HTMLElement,
  host: () => HTMLElement,
): () => void {
  const doc = body.ownerDocument;
  const win = doc.defaultView ?? window;
  let session: { stop(): void } | null = null;

  const caretNear = (x: number, y: number): void => {
    if (!editor.isMounted) return;
    const view = editor.tiptap.view;
    const prose = rectOf(view.dom);
    const hit = view.posAtCoords({
      left: Math.min(Math.max(x, prose.left + 4), prose.right - 4),
      top: Math.min(Math.max(y, prose.top + 1), prose.bottom - 1),
    });
    if (hit) editor.selection.set(hit.pos);
    editor.focus();
  };

  const onDown = (e: PointerEvent): void => {
    if (e.button !== 0 || e.target !== body || e.pointerType === "touch" || !editor.isMounted)
      return;
    const startX = e.clientX;
    const startY = e.clientY;
    let x = startX;
    let y = startY;
    let pressed: number | undefined = startY;
    let active = false;
    let box: HTMLElement | null = null;
    let frame = 0;
    let last = performance.now();
    const scroller = scrollParent(editor.tiptap.view.dom);
    const view = editor.tiptap.view;

    const select = (): void => {
      const left = Math.min(startX, x);
      const top = Math.min(startY, y);
      const right = Math.max(startX, x);
      const bottom = Math.max(startY, y);
      if (box) {
        box.style.transform = `translate(${left}px, ${top}px)`;
        box.style.inlineSize = `${right - left}px`;
        box.style.blockSize = `${bottom - top}px`;
      }
      // The document says which blocks there are: not every one carries its id in the page (toggles, formulas, the
      // table of contents), and a range with a gap in it is refused.
      const ids: (string | null)[] = [];
      let from = -1;
      let to = -1;
      view.state.doc.forEach((node, offset, i) => {
        const id: unknown = node.attrs["id"];
        ids.push(typeof id === "string" ? id : null);
        const dom = view.nodeDOM(offset);
        if (!(dom instanceof Element)) return;
        const r = rectOf(dom);
        if (r.bottom >= top && r.top <= bottom && r.right >= left && r.left <= right) {
          if (from < 0) from = i;
          to = i;
        }
      });
      const hit = from < 0 ? [] : ids.slice(from, to + 1).filter((id) => id !== null);
      if (hit.length > 0) editor.blocks.select(hit as never);
    };
    const update = (now: number): void => {
      if (!autoscrollStep(scroller, win, y, now - last, win.innerHeight, pressed))
        pressed = undefined;
      last = now;
      select();
      frame = win.requestAnimationFrame(update);
    };
    const onMove = (m: PointerEvent): void => {
      x = m.clientX;
      y = m.clientY;
      if (!active && Math.hypot(x - startX, y - startY) > THRESHOLD) {
        active = true;
        box = doc.createElement("div");
        box.className = "muharrir-rubberband";
        box.style.left = "0px"; // physical, like the pointer: the logical start is the far edge in right to left
        box.style.right = "auto";
        host().append(box);
        editor.focus();
        last = performance.now();
        frame = win.requestAnimationFrame(update);
      }
      if (active) m.preventDefault();
    };
    const finish = (): void => {
      win.removeEventListener("pointermove", onMove, true);
      win.removeEventListener("pointerup", onUp, true);
      win.removeEventListener("pointercancel", finish, true);
      win.cancelAnimationFrame(frame);
      box?.remove();
      session = null;
    };
    const onUp = (u: PointerEvent): void => {
      const wasDrag = active;
      if (wasDrag) {
        // Where the pointer was let go counts, also when that was before the next frame.
        x = u.clientX;
        y = u.clientY;
        select();
      }
      finish();
      if (!wasDrag) caretNear(u.clientX, u.clientY);
    };
    win.addEventListener("pointermove", onMove, true);
    win.addEventListener("pointerup", onUp, true);
    win.addEventListener("pointercancel", finish, true);
    session = { stop: finish };
    e.preventDefault();
  };
  body.addEventListener("pointerdown", onDown);
  return () => {
    body.removeEventListener("pointerdown", onDown);
    session?.stop();
  };
}
