import type { VirtualElement } from "@floating-ui/dom";
import { useCallback, useEffect, useRef, useState } from "react";
import { useEditorContext } from "../context/editor-context.tsx";
import { eventPassesThrough } from "../geometry/dom-root.ts";
import { HANDLE_EDGE, type HandleFit, handleAnchor, handleFit } from "../geometry/handle-anchor.ts";
import { handleTargetAt } from "../geometry/hover-zone.ts";
import { Overlay } from "../ui/overlay.tsx";
import { IconButton } from "../ui/primitives.tsx";
import { type DragSession, startBlockDrag } from "./drag-engine.ts";

// module-state-ok: immutable timing constants (docs/internals/behaviors.md §9)
const HOVER_IN_MS = 80;
const HOVER_OUT_MS = 150;
/** From one block's row to the next: quick enough to follow the pointer, slow enough not to flicker on the way. */
const HOVER_SWITCH_MS = 40;

/** Controls laid over the page: a pointer over one points at it, not at the line under it. */
// module-state-ok: immutable selector
const OTHER_UI =
  "button, a[href], input, textarea, select, [role=menu], [role=listbox], [role=dialog], [role=toolbar], [contenteditable=true]";

/** Air between the handle and the text it belongs to; a table's row grips (14 px, 3 px off the table) need their own. */
// module-state-ok: immutable geometry constants
const GAP = { text: 8, table: 22 } as const;

interface Hover {
  readonly id: string;
  readonly el: HTMLElement;
  readonly type: string;
  readonly fit: Exclude<HandleFit, "none">;
}

const gapOf = (type: string): number => (type === "table" ? GAP.table : GAP.text);

/** Where the handle hangs: a table keeps its whole box (its grips need the clearance), the rest its first line. */
const anchorOf = (el: HTMLElement, type: string, rtl: boolean): HTMLElement | VirtualElement =>
  type === "table" ? el : handleAnchor(el, type, rtl);

interface PointerAt {
  readonly x: number;
  readonly y: number;
  /** On the handle row itself. */
  readonly onHandle: boolean;
  /** Over a control outside the editor. */
  readonly covered: boolean;
}

/** What a pointer event is over, read while the event is dispatched (its composed path is empty afterward). */
function pointerAt(e: PointerEvent, root: HTMLElement, row: HTMLElement | null): PointerAt {
  const onHandle = eventPassesThrough(e, row);
  const first = e.composedPath()[0];
  const covered =
    !onHandle &&
    !eventPassesThrough(e, root) &&
    typeof Element !== "undefined" &&
    first instanceof Element &&
    first.closest(OTHER_UI) !== null;
  return { x: e.clientX, y: e.clientY, onHandle, covered };
}

/**
 * Block handle: "+" (add below) and a grip (drag to move, click for the block menu) next to the hovered block.
 * Appears after 80 ms of hover and hides 150 ms after leaving (hysteresis), never while typing or dragging.
 * The hover row of a block is the whole width of the column, the gutter where the handle lives and a little past the
 * line's end, and the air between two blocks belongs to the nearer one (EC-HND-04). It never lies on the text: where
 * the margin has no room for the row the grip stands alone, and where that does not fit either the handle stays away
 * (on touch the docked toolbar carries it, EC-HND-03).
 */
export function BlockHandle({
  seed,
}: {
  /** Last pointer position seen by the lazy gate while this chunk was loading (hover that happened before mount). */
  readonly seed?: { readonly current: { x: number; y: number } | null };
}): React.JSX.Element | null {
  const { editor, dir, rootRef, portalHost, announce, openBlockMenu, blockMenu, classNames } =
    useEditorContext();
  const [hover, setHover] = useState<Hover | null>(null);
  const [dragging, setDragging] = useState(false);
  const session = useRef<DragSession | null>(null);
  const over = useRef(false);
  const timers = useRef<{
    show?: ReturnType<typeof setTimeout>;
    hide?: ReturnType<typeof setTimeout>;
  }>({});
  /** The block a show is scheduled for. */
  const pending = useRef<string | null>(null);
  /** The block whose handle is on screen. */
  const shown = useRef<string | null>(null);
  const typing = useRef(false);
  const rowRef = useRef<HTMLDivElement | null>(null);

  const hideLater = useCallback(() => {
    pending.current = null;
    clearTimeout(timers.current.show);
    clearTimeout(timers.current.hide);
    timers.current.hide = setTimeout(() => {
      if (over.current) return;
      shown.current = null;
      setHover(null);
    }, HOVER_OUT_MS);
  }, []);

  const hideNow = useCallback(() => {
    pending.current = null;
    shown.current = null;
    clearTimeout(timers.current.show);
    setHover(null);
  }, []);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const body = root.querySelector<HTMLElement>(".muharrir-editor-body") ?? root;
    const rtl = dir === "rtl";
    const resolve = (x: number, y: number): void => {
      typing.current = false;
      const view = editor.tiptap.view;
      const entry = handleTargetAt(view, body, x, y, rtl);
      const el = entry ? (view.nodeDOM(entry.pos) as HTMLElement | null) : null;
      const id = entry?.node.attrs["id"];
      if (!entry || !el || typeof id !== "string") {
        hideLater();
        return;
      }
      const type = entry.node.type.name;
      const fit = handleFit(anchorOf(el, type, rtl), el, gapOf(type), rtl);
      if (fit === "none") {
        hideLater();
        return;
      }
      clearTimeout(timers.current.hide);
      if (id === shown.current) {
        // Back on the shown block before a switch to another one fired: it stays.
        pending.current = null;
        clearTimeout(timers.current.show);
        return;
      }
      if (id === pending.current) return;
      pending.current = id;
      clearTimeout(timers.current.show);
      timers.current.show = setTimeout(
        () => {
          pending.current = null;
          shown.current = id;
          setHover({ id, el, type, fit });
        },
        shown.current ? HOVER_SWITCH_MS : HOVER_IN_MS,
      );
    };
    // Hover is read on the whole document, not only over the text: the gutter where the handle sits and the space past
    // the column's end are outside the editor's own box, and leaving that box must not hide a handle the pointer is
    // still beside, or traveling to. One measurement per frame.
    let frame = 0;
    let last: PointerAt | null = null;
    const flush = (): void => {
      frame = 0;
      const at = last;
      last = null;
      if (!at || dragging || !editor.isEditable || !editor.isMounted) return;
      // The event says whether the pointer is on the handle: a flag kept by enter and leave would stay set when the row
      // moves or unmounts under a still pointer (no leave event fires then), and the handle would never come back.
      over.current = at.onHandle;
      if (at.onHandle) return; // on the handle: it stays with its block, whatever row it overlaps
      if (at.covered) {
        hideLater();
        return;
      }
      try {
        resolve(at.x, at.y);
      } catch {
        // Hover is cosmetic: an environment without hit testing (jsdom) must never take the editor down.
      }
    };
    const onMove = (e: PointerEvent): void => {
      if (dragging || e.pointerType === "touch" || !editor.isEditable || !editor.isMounted) return;
      if (e.buttons !== 0) return; // selecting text / pressing
      last = pointerAt(e, root, rowRef.current);
      if (!frame) frame = requestAnimationFrame(flush);
    };
    // Touch has no hover: a tap on a block shows its handle (beside it, for as long as nothing is typed), so blocks can
    // be moved and opened by finger too. A press that moves is a scroll, not a tap.
    let press: { x: number; y: number; at: number } | null = null;
    const onDown = (e: PointerEvent): void => {
      press = e.pointerType === "touch" ? { x: e.clientX, y: e.clientY, at: Date.now() } : null;
    };
    const onUp = (e: PointerEvent): void => {
      if (
        e.pointerType !== "touch" ||
        !press ||
        dragging ||
        !editor.isEditable ||
        !editor.isMounted
      )
        return;
      const still =
        Math.hypot(e.clientX - press.x, e.clientY - press.y) < 10 && Date.now() - press.at < 500;
      press = null;
      if (!still) return;
      pending.current = null;
      revealedAt = Date.now();
      resolve(e.clientX, e.clientY);
    };
    // The pointer left the window (no element took it over).
    const onOut = (e: PointerEvent): void => {
      if (e.pointerType === "touch" || e.relatedTarget) return;
      last = null;
      over.current = false;
      hideLater();
    };
    const onKey = (): void => {
      typing.current = true;
      hideNow();
    };
    // A scroll moves the text under a still pointer: the handle would stay with a block the pointer has left, or ride it
    // up under the page's header. It goes, and the next pointer move shows the handle of whatever is under it now.
    let revealedAt = 0;
    const onScroll = (e: Event): void => {
      if (dragging) return;
      // Only a scroll that moves this editor counts (the page, or a scroller around the editor): a sidebar or a chat
      // panel scrolling beside it, or a menu scrolling inside its own list, leaves the handle alone.
      const target = e.target;
      const moves =
        target === root.ownerDocument ||
        (typeof Node !== "undefined" && target instanceof Node && target.contains(root));
      if (!moves) return;
      // A tap that just revealed the handle may scroll the caret into view (the soft keyboard opening): keep it.
      if (Date.now() - revealedAt < 600) return;
      over.current = false;
      hideNow();
    };
    const doc = root.ownerDocument;
    const win = doc.defaultView;
    win?.addEventListener("scroll", onScroll, { capture: true, passive: true });
    doc.addEventListener("pointermove", onMove, { passive: true });
    doc.addEventListener("pointerout", onOut);
    body.addEventListener("pointerdown", onDown);
    body.addEventListener("pointerup", onUp);
    root.addEventListener("keydown", onKey, true);
    const seeded = seed?.current;
    if (seeded && !dragging && editor.isEditable && editor.isMounted) {
      try {
        resolve(seeded.x, seeded.y);
      } catch {
        // Hover is cosmetic: an environment without hit testing (jsdom) must never take the editor down.
      }
    }
    return () => {
      win?.removeEventListener("scroll", onScroll, { capture: true });
      doc.removeEventListener("pointermove", onMove);
      doc.removeEventListener("pointerout", onOut);
      body.removeEventListener("pointerdown", onDown);
      body.removeEventListener("pointerup", onUp);
      root.removeEventListener("keydown", onKey, true);
      cancelAnimationFrame(frame);
      clearTimeout(timers.current.show);
      clearTimeout(timers.current.hide);
      pending.current = null; // a re-run (StrictMode, `dragging` change) must be able to schedule the same block again
    };
  }, [editor, rootRef, dragging, hideLater, hideNow, seed, dir]);

  // The hovered block's element can be rebuilt by an edit (a task ticked, a block retyped): follow it to its new element,
  // or drop the handle when the block is gone. A handle anchored to a detached element would jump to the window corner.
  useEffect(() => {
    if (!hover) return;
    const follow = (): void => {
      if (hover.el.isConnected) return;
      const ref = editor.blocks.get(hover.id as never);
      const el = ref ? (editor.tiptap.view.nodeDOM(ref.pos) as HTMLElement | null) : null;
      if (!el?.isConnected) shown.current = null;
      setHover(el?.isConnected ? { ...hover, el } : null);
    };
    follow();
    const tiptap = editor.tiptap;
    tiptap.on("transaction", follow);
    return () => {
      tiptap.off("transaction", follow);
    };
  }, [hover, editor]);

  if (!hover || !editor.isEditable || blockMenu) return null;
  const t = editor.t;
  const rtl = dir === "rtl";
  const table = hover.type === "table";
  const anchor = anchorOf(hover.el, hover.type, rtl);

  const addBelow = (): void => {
    const ref = editor.blocks.get(hover.id as never);
    if (!ref) return;
    const empty = ref.type === "paragraph" && ref.text === "";
    if (empty) editor.selection.set(ref.pos + 1);
    else {
      const isItem = ref.type === "listItem" || ref.type === "taskItem";
      const input = isItem
        ? { type: ref.type, content: [{ type: "paragraph" }] }
        : { type: "paragraph" };
      const created = editor.blocks.insert(input as never, { after: hover.id as never });
      const next = created[0] ? editor.blocks.get(created[0]) : null;
      if (!next) return;
      editor.selection.set(next.pos + 1);
    }
    editor.focus();
    editor.commands.insertText("/"); // opens the slash menu exactly as typing would
  };

  const startDrag = (e: React.PointerEvent<HTMLButtonElement>): void => {
    if (e.button !== 0) return;
    e.preventDefault();
    const host = portalHost(root()).element;
    setDragging(true);
    session.current = startBlockDrag(e.nativeEvent, hover.id, {
      editor,
      host,
      rtl,
      announce,
      onClick: () => {
        editor.blocks.select(hover.id as never);
        openBlockMenu(hover.id);
      },
      onEnd: () => {
        session.current = null;
        shown.current = null;
        setDragging(false);
        setHover(null);
      },
    });
  };
  const root = (): HTMLElement => rootRef.current ?? document.body;

  return (
    <Overlay
      open={!dragging}
      anchor={anchor}
      className={["muharrir-handle", classNames?.handle].filter(Boolean).join(" ")}
      placement={table ? (rtl ? "right-start" : "left-start") : rtl ? "right" : "left"}
      offset={gapOf(hover.type)}
      padding={HANDLE_EDGE}
      withinScroller
      dir={rtl ? "rtl" : "ltr"}
    >
      <div
        ref={rowRef}
        className="muharrir-handle-row"
        onPointerEnter={() => {
          over.current = true;
          clearTimeout(timers.current.hide);
        }}
        onPointerLeave={() => {
          over.current = false;
          hideLater();
        }}
      >
        {hover.fit === "row" ? (
          <IconButton
            icon="plus"
            label={t.t("handle.add")}
            onMouseDown={(e) => e.preventDefault()}
            onClick={addBelow}
            tabIndex={-1}
          />
        ) : null}
        <IconButton
          icon="grip"
          label={t.t("handle.drag")}
          className="muharrir-grip"
          onPointerDown={startDrag}
          tabIndex={-1}
        />
      </div>
    </Overlay>
  );
}
