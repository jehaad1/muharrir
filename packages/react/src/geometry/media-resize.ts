import type { MediaContext, MuharrirEditor } from "@muharrir/core";
import { rectOf } from "./autoscroll.ts";
import { activeElementOf } from "./dom-root.ts";

// module-state-ok: immutable interaction constants (percent steps, bounds mirror the schema: 5–100 %)
const STEP = 5;
const STEP_BIG = 20;
const MIN = 5;
const MAX = 100;

const clamp = (pct: number): number => Math.round(Math.min(MAX, Math.max(MIN, pct)) * 10) / 10;

/** Persist the width (one transaction = one undo step). Only image and video carry a width. */
function commit(
  editor: MuharrirEditor,
  media: Pick<MediaContext, "pos" | "kind">,
  width: number,
): boolean {
  const args = { pos: media.pos, attrs: { width } };
  if (media.kind === "image") return editor.commands.updateImage(args);
  if (media.kind === "video") return editor.commands.updateVideo(args);
  return false;
}

/**
 * Pointer resize of a media block from its corner handle (EC-MED-20): the width is a percentage of the content
 * column, the drag direction follows the block's own direction (dragging toward the inline-end widens, in RTL too),
 * the preview is a CSS custom property (no transactions while dragging) and `Esc` cancels.
 */
export function beginMediaResize(
  editor: MuharrirEditor,
  media: MediaContext,
  figure: HTMLElement,
  start: PointerEvent,
): void {
  const container = figure.parentElement;
  if (!container) return;
  start.preventDefault();
  const doc = figure.ownerDocument;
  const win = doc.defaultView ?? window;
  const startPx = rectOf(figure).width;
  const columnPx = rectOf(container).width || 1;
  const sign = getComputedStyle(figure).direction === "rtl" ? -1 : 1;
  const original = figure.style.getPropertyValue("--muharrir-media-width");
  let width = clamp((startPx / columnPx) * 100);
  const startWidth = width;

  const onMove = (e: PointerEvent): void => {
    width = clamp(((startPx + sign * (e.clientX - start.clientX)) / columnPx) * 100);
    figure.style.setProperty("--muharrir-media-width", `${width}%`);
  };
  const finish = (cancel: boolean): void => {
    win.removeEventListener("pointermove", onMove, true);
    win.removeEventListener("pointerup", onUp, true);
    win.removeEventListener("pointercancel", onCancel, true);
    win.removeEventListener("keydown", onKey, true);
    if (cancel || width === startWidth) {
      if (original) figure.style.setProperty("--muharrir-media-width", original);
      else figure.style.removeProperty("--muharrir-media-width");
    } else commit(editor, media, width);
    editor.focus();
  };
  const onUp = (): void => finish(false);
  const onCancel = (): void => finish(true);
  const onKey = (k: KeyboardEvent): void => {
    if (k.key !== "Escape") return;
    k.preventDefault();
    k.stopPropagation();
    finish(true);
  };
  win.addEventListener("pointermove", onMove, true);
  win.addEventListener("pointerup", onUp, true);
  win.addEventListener("pointercancel", onCancel, true);
  win.addEventListener("keydown", onKey, true);
}

/**
 * `Alt+←/→` on a selected image/video: 5 % per press (`Shift` 20 %), mirrored in RTL so → always moves the
 * inline-end edge outward in LTR and ← in RTL. Returns a disposer.
 */
export function attachMediaKeys(editor: MuharrirEditor, doc: Document = document): () => void {
  const onKeyDown = (e: KeyboardEvent): void => {
    if (!e.altKey || e.ctrlKey || e.metaKey || !editor.isMounted || !editor.isEditable) return;
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    if (!editor.tiptap.view.dom.contains(activeElementOf(editor.tiptap.view.dom))) return;
    const media = editor.selection.media();
    if (!media?.nodeSelected || (media.kind !== "image" && media.kind !== "video")) return;
    const figure = editor.tiptap.view.nodeDOM(media.pos);
    if (!(figure instanceof HTMLElement)) return;
    const rtl = getComputedStyle(figure).direction === "rtl";
    const widen = (e.key === "ArrowRight") !== rtl;
    const current =
      media.width ??
      clamp((rectOf(figure).width / (rectOf(figure.parentElement ?? figure).width || 1)) * 100);
    const step = e.shiftKey ? STEP_BIG : STEP;
    e.preventDefault();
    e.stopPropagation();
    commit(editor, media, clamp(current + (widen ? step : -step)));
  };
  doc.addEventListener("keydown", onKeyDown, true);
  return () => doc.removeEventListener("keydown", onKeyDown, true);
}
