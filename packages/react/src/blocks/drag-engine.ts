import type { MuharrirEditor } from "@muharrir/core";
import { AUTOSCROLL_ZONE, autoscrollStep, rectOf, scrollParent } from "../geometry/autoscroll.ts";
import { type Dragged, type DropTarget, findDropTarget } from "../geometry/drop-target.ts";

/** What the engine needs from its surroundings. */
export interface DragDeps {
  readonly editor: MuharrirEditor;
  /** Where ghost and indicator are mounted (the overlay portal host). */
  readonly host: HTMLElement;
  readonly rtl: boolean;
  readonly announce: (message: string) => void;
  /** Pointer released without dragging: the grip was clicked. */
  readonly onClick: () => void;
  /** Called when the session ends for any reason. */
  readonly onEnd: () => void;
  /**
   * The lowest line (viewport y) of the page a block can be dropped on, when a toolbar is docked over its end. A drag
   * that starts on that toolbar neither scrolls nor drops until the pointer has reached the text.
   */
  readonly floor?: () => number;
}

/** Lifecycle (docs/internals/behaviors.md §7.2): pressed → armed (threshold or long-press) → dragging → drop | canceled. */
export type DragPhase = "pressed" | "dragging" | "done";

/** Handle to a running drag session (tests and the keyboard path can cancel it). */
export interface DragSession {
  readonly phase: DragPhase;
  cancel(reason: string): void;
}

// module-state-ok: immutable timing constants (docs/internals/behaviors.md §9)
const THRESHOLD = { mouse: 4, other: 8 } as const;
const LONG_PRESS_MS = 250;
/** The longest wait for the click that follows a tap. */
const TAP_CLICK_MS = 350;

/** The movable blocks for a drag that starts on `id`: the block selection if it contains the block, else the block. */
export function draggedFor(editor: MuharrirEditor, id: string): Dragged | null {
  const ref = editor.blocks.get(id as never);
  if (!ref) return null;
  const state = editor.tiptap.state;
  const sel = state.selection;
  const selected = sel.toJSON() as { type?: string };
  if (selected.type === "muharrirBlockRange" && sel.from <= ref.pos && ref.pos < sel.to) {
    const ids: string[] = [];
    const $from = state.doc.resolve(sel.from);
    $from.parent.forEach((child, offset) => {
      const start = $from.start() + offset;
      const cid = child.attrs["id"];
      if (start >= sel.from && start < sel.to && typeof cid === "string") ids.push(cid);
    });
    return { from: sel.from, to: sel.to, ids };
  }
  const node = state.doc.nodeAt(ref.pos);
  if (!node) return null;
  return { from: ref.pos, to: ref.pos + node.nodeSize, ids: [id] };
}

/** Start tracking a pointer press on a block grip. */
export function startBlockDrag(event: PointerEvent, id: string, deps: DragDeps): DragSession {
  const { editor, host } = deps;
  const doc = host.ownerDocument;
  const win = doc.defaultView ?? window;
  const threshold = event.pointerType === "mouse" ? THRESHOLD.mouse : THRESHOLD.other;
  const startX = event.clientX;
  const startY = event.clientY;
  const grip = event.currentTarget as HTMLElement | null;
  let phase: DragPhase = "pressed";
  let lastX = startX;
  let lastY = startY;
  let altKey = event.altKey;
  let dragged: Dragged | null = null;
  let target: DropTarget | null = null;
  // The gap the person aimed at is a block id, not a place on screen: when the page changes under the drag (a remote edit,
  // an AI run, an image loading above) the pointer is read against where that block went (EC-DND-10).
  let seen = editor.tiptap.state.doc;
  let anchorTop = 0;
  let shift = 0;
  let ghost: HTMLElement | null = null;
  let line: HTMLElement | null = null;
  let frame = 0;
  let lastTime = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let scroller: HTMLElement | null = null;
  /** The pointer has been over the text, clear of the docked toolbar's edge: the page may scroll toward it now. */
  let entered = deps.floor === undefined;
  /** Where the block was grabbed, until the pointer has been clear of the edges. */
  let from: number | undefined = startY;
  const floor = (): number => deps.floor?.() ?? win.innerHeight;

  const releaseCapture = (): void => {
    try {
      if (grip && event.pointerId !== undefined) grip.releasePointerCapture(event.pointerId);
    } catch {
      /* capture already released */
    }
  };
  const finish = (): void => {
    if (phase === "done") return;
    phase = "done";
    clearTimeout(timer);
    win.cancelAnimationFrame(frame);
    win.removeEventListener("pointermove", onMove, true);
    win.removeEventListener("pointerup", onUp, true);
    win.removeEventListener("pointercancel", onCancel, true);
    win.removeEventListener("keydown", onKey, true);
    win.removeEventListener("blur", onCancel);
    releaseCapture();
    ghost?.remove();
    line?.remove();
    doc.documentElement.classList.remove("muharrir-dragging");
    for (const el of editor.tiptap.view.dom.querySelectorAll(".muharrir-drag-source"))
      el.classList.remove("muharrir-drag-source");
    deps.onEnd();
  };
  const cancel = (reason: string): void => {
    if (phase === "done") return;
    if (phase === "dragging") deps.announce(editor.t.t("dnd.cancelled"));
    void reason;
    finish();
  };

  const arm = (): void => {
    if (phase !== "pressed") return;
    dragged = draggedFor(editor, id);
    if (!dragged) {
      cancel("block-gone");
      return;
    }
    phase = "dragging";
    clearTimeout(timer);
    doc.documentElement.classList.add("muharrir-dragging");
    const view = editor.tiptap.view;
    const firstEl = view.nodeDOM(dragged.from) as HTMLElement | null;
    if (firstEl) {
      ghost = firstEl.cloneNode(true) as HTMLElement;
      for (const el of [ghost, ...ghost.querySelectorAll<HTMLElement>("[id],[data-id]")]) {
        el.removeAttribute("id");
        el.removeAttribute("data-id");
        el.removeAttribute("contenteditable");
      }
      const rect = rectOf(firstEl);
      ghost.className = `${ghost.className} muharrir-drag-ghost`;
      ghost.setAttribute("aria-hidden", "true");
      ghost.style.inlineSize = `${Math.min(rect.width, 360)}px`;
      // Pointer coordinates are physical: pin the ghost to the viewport's physical corner, so in right to left the
      // logical start (the right edge) does not throw it off screen. The position rides on `translate`, leaving
      // `transform` (and `scale`, `rotate`) free for a host's lift without moving the ghost off the pointer.
      ghost.style.left = "0px";
      ghost.style.right = "auto";
      ghost.style.top = "0px";
      host.append(ghost);
    }
    line = doc.createElement("div");
    line.className = "muharrir-drop-indicator";
    line.hidden = true;
    line.style.left = "0px"; // physical, like the ghost: in right to left the logical start is the window's far edge
    line.style.right = "auto";
    host.append(line);
    // Mark the sources so they dim while being dragged.
    $sources();
    scroller = scrollParent(view.dom);
    lastTime = performance.now();
    frame = win.requestAnimationFrame(tick);
  };
  const $sources = (): void => {
    if (!dragged) return;
    const view = editor.tiptap.view;
    view.state.doc.nodesBetween(dragged.from, dragged.to, (node, pos) => {
      if (
        pos >= (dragged?.from ?? 0) &&
        pos + node.nodeSize <= (dragged?.to ?? 0) &&
        typeof node.attrs["id"] === "string"
      ) {
        (view.nodeDOM(pos) as HTMLElement | null)?.classList.add("muharrir-drag-source");
      }
      return false;
    });
  };

  /** The gap under the pointer, followed through changes of the page; `null` when the block it was next to is gone. */
  const aim = (x: number, y: number): DropTarget | null | "gone" => {
    const doc = editor.tiptap.state.doc;
    if (doc !== seen && target) {
      seen = doc;
      if (!editor.blocks.get(target.targetId as never)) return "gone";
      const at = blockEl(target.targetId);
      if (at) shift += rectOf(at).top - anchorTop;
    }
    seen = doc;
    const next =
      dragged && y <= floor() ? findDropTarget(editor, x, y + shift, dragged, deps.rtl) : null;
    const el = next ? blockEl(next.targetId) : null;
    if (el) anchorTop = rectOf(el).top;
    return next;
  };
  const blockEl = (blockId: string): Element | null =>
    editor.tiptap.view.dom.querySelector(`[data-id="${CSS.escape(blockId)}"]`);

  const tick = (now: number): void => {
    if (phase !== "dragging" || !dragged) return;
    const dt = now - lastTime;
    lastTime = now;
    const bottom = floor();
    if (lastY < bottom - AUTOSCROLL_ZONE) entered = true;
    if (entered && lastY <= bottom && !autoscrollStep(scroller, win, lastY, dt, bottom, from))
      from = undefined;
    // One layout pass per frame: drop target, indicator, ghost.
    const aimed = aim(lastX, lastY);
    if (aimed === "gone") {
      cancel("target-gone");
      return;
    }
    target = aimed;
    if (line) {
      if (target?.valid && !target.noop) {
        line.hidden = false;
        line.style.transform = `translate(${target.indicator.left}px, ${target.indicator.y - 1}px)`;
        line.style.inlineSize = `${target.indicator.right - target.indicator.left}px`;
      } else line.hidden = true;
    }
    if (ghost) ghost.style.translate = `${lastX + 12}px ${lastY + 12}px`;
    host.dataset["dropState"] = target ? (target.valid ? "valid" : "invalid") : "none";
    frame = win.requestAnimationFrame(tick);
  };

  const onMove = (e: PointerEvent): void => {
    if (e.pointerId !== event.pointerId) return;
    lastX = e.clientX;
    lastY = e.clientY;
    altKey = e.altKey;
    if (phase === "pressed") {
      const moved = Math.hypot(lastX - startX, lastY - startY);
      // The grip is made for dragging (it never scrolls the page: `touch-action: none`), so a finger or a pen that moves
      // it past the threshold starts the drag at once, like a mouse; holding still arms it too (the long-press below).
      if (moved > threshold) arm();
    } else if (phase === "dragging") e.preventDefault();
  };
  const click = (): void => {
    if (phase === "done") return;
    finish();
    deps.onClick();
  };
  /**
   * After a finger lifts, the browser still sends the click of that tap. What the tap opens takes the grip away (the
   * docked toolbar goes with the focus), and that click would land on the text behind it and move the caret: wait for it.
   */
  const tapped = (): void => {
    clearTimeout(timer);
    if (event.pointerType !== "touch" || !grip) {
      click();
      return;
    }
    grip.addEventListener("click", click, { once: true });
    timer = setTimeout(click, TAP_CLICK_MS);
  };
  const onUp = (e: PointerEvent): void => {
    if (e.pointerId !== event.pointerId) return;
    if (phase === "pressed") {
      tapped();
      return;
    }
    if (phase !== "dragging" || !dragged) {
      finish();
      return;
    }
    // Resolve the target at the release point, then drop in exactly one transaction.
    const aimed = aim(e.clientX, e.clientY);
    if (aimed === "gone") {
      cancel("target-gone"); // the block the indicator pointed at was removed meanwhile: nothing moves, and it is said
      return;
    }
    const final = aimed;
    const ids = dragged.ids;
    finish();
    if (!final?.valid || final.noop) return;
    const position = final.position as never;
    if (altKey) {
      const inputs = ids
        .map((i) => editor.blocks.get(i as never)?.toJSON())
        .filter((j): j is NonNullable<typeof j> => j != null)
        .map((json) => {
          const { attrs, ...rest } = json as { attrs?: Record<string, unknown> } & Record<
            string,
            unknown
          >;
          const { id: _id, ...kept } = attrs ?? {};
          return { ...rest, attrs: kept } as never;
        });
      const created = editor.blocks.insert(inputs, position);
      if (created.length > 0) {
        editor.blocks.select(created);
        editor.focus();
        deps.announce(editor.t.t("dnd.copied", { count: created.length }));
      }
    } else if (
      final.wrap
        ? editor.blocks.moveWrapped(ids as never, position, final.wrap)
        : editor.blocks.move(ids as never, position)
    ) {
      editor.blocks.select(ids as never);
      editor.focus();
      deps.announce(editor.t.t("dnd.moved", { count: ids.length }));
    }
  };
  const onCancel = (e?: Event): void => {
    if (e instanceof PointerEvent && e.pointerId !== event.pointerId) return;
    cancel("pointer-cancel");
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      cancel("escape");
    }
    altKey = e.altKey;
  };

  win.addEventListener("pointermove", onMove, true);
  win.addEventListener("pointerup", onUp, true);
  win.addEventListener("pointercancel", onCancel, true);
  win.addEventListener("keydown", onKey, true);
  win.addEventListener("blur", onCancel);
  try {
    grip?.setPointerCapture(event.pointerId);
  } catch {
    /* synthetic events have no active pointer */
  }
  if (event.pointerType !== "mouse") timer = setTimeout(arm, LONG_PRESS_MS);
  return {
    get phase() {
      return phase;
    },
    cancel,
  };
}
