import type { Placement } from "@floating-ui/dom";
import { useEffect, useMemo, useState } from "react";
import { useEditorContext } from "../context/editor-context.tsx";
import { createPositionService } from "../geometry/position-service.ts";
import { useActiveState, useEditorState } from "../hooks/use-editor-state.ts";
import { Overlay } from "./overlay.tsx";
import { IconButton } from "./primitives.tsx";
import { formatShortcut } from "./shortcut.ts";
import {
  controlOf,
  isOffered,
  type ToolbarCustomItem,
  type ToolbarItemId,
  type ToolbarMenuId,
} from "./toolbar-items.ts";

const DEFAULT_ITEMS: readonly Exclude<ToolbarItemId, ToolbarMenuId>[] = [
  "bold",
  "italic",
  "underline",
  "strike",
  "code",
  "link",
];

/** What a finger wants at the words it has just selected; the docked toolbar carries the rest. */
const TOUCH_ITEMS: readonly Exclude<ToolbarItemId, ToolbarMenuId>[] = [
  "bold",
  "italic",
  "highlight",
  "link",
  "comment",
];
/**
 * A finger's selection has two round handles hanging under its ends, and the system's own menu (copy, paste) above it:
 * the bar goes under the handles, and where there is no room there, above that menu.
 */
const touchOffset = (placement: Placement): number => (placement.startsWith("top") ? 64 : 28);
/** A selection still being drawn out by its handles has no bar: it comes when the ends have rested this long. */
const REST_MS = 250;

/** Props of {@link BubbleToolbar}. */
export interface BubbleToolbarProps {
  /** Its controls (default: bold, italic, underline, strike, code, link; on touch bold, italic, highlight, link). */
  readonly items?: readonly (Exclude<ToolbarItemId, ToolbarMenuId> | ToolbarCustomItem)[];
  /** Stand clear of a finger's selection handles and of the system's selection menu, with fewer controls. */
  readonly touch?: boolean;
}

/** `true` once `key` has not changed for a moment (always, when `wait` is off). */
function useRested(key: string, wait: boolean): boolean {
  const [rested, setRested] = useState("");
  useEffect(() => {
    if (!wait) return;
    const timer = setTimeout(() => setRested(key), REST_MS);
    return () => clearTimeout(timer);
  }, [key, wait]);
  return !wait || rested === key;
}

/**
 * Selection toolbar anchored to the FIRST line of the selection (never the bounding-box center), flipped/shifted
 * to stay on screen, and held open while the link popover is in use. A pointer convenience: keyboard users use the
 * fixed toolbar and shortcuts, so its buttons are not tab stops. With `touch` it hangs under the last line instead.
 */
export function BubbleToolbar({
  touch = false,
  items,
}: BubbleToolbarProps): React.JSX.Element | null {
  const { editor, openLink, linkOpen, ui, classNames } = useEditorContext();
  const service = useMemo(
    () => createPositionService(() => (editor.isMounted ? editor.tiptap.view : null)),
    [editor],
  );
  const state = useActiveState();
  const sel = useEditorState(editor, (e) => {
    const range = e.selection.range();
    const { from, to } = range;
    // A picked picture has its own tools in the same place, also when its caption holds words.
    const blank = range.blank || e.selection.media()?.nodeSelected === true;
    // A selection spanning only block boundaries has no text worth formatting.
    // A caret moves on every keystroke: expose positions only for a real range, or typing would re-render this
    // component per character (docs/internals/performance.md: zero React commits per typed character).
    return {
      from: blank ? 0 : from,
      to: blank ? 0 : to,
      empty: blank,
      focused: e.isFocused,
      editable: e.isEditable,
      // By finger, a cell selection has its tools elsewhere: only words get the bar.
      words:
        blank ||
        !touch ||
        (!e.selection.table()?.cellSelection && e.selection.get().text.trim() !== ""),
    };
  });
  const rested = useRested(`${sel.from}-${sel.to}`, touch);
  const visible =
    sel.editable &&
    !sel.empty &&
    sel.words &&
    rested &&
    (sel.focused || linkOpen) &&
    state.blockType !== "codeBlock";
  const anchor = useMemo(
    () =>
      visible && editor.isMounted
        ? service.anchorFor(sel.from, sel.to, touch ? "union" : "first-line")
        : null,
    [visible, editor, service, sel.from, sel.to, touch],
  );
  const list = (items ?? ui?.bubble?.items ?? (touch ? TOUCH_ITEMS : DEFAULT_ITEMS))
    .map((item) => controlOf(editor, item))
    .filter((spec) => isOffered(editor, spec));
  if (list.length === 0) return null;
  return (
    <Overlay
      open={visible}
      anchor={anchor}
      className={["muharrir-bubble", classNames?.bubble].filter(Boolean).join(" ")}
      role="toolbar"
      label={editor.t.t("editor.label")}
      placement={touch ? "bottom" : "top"}
      offset={touch ? touchOffset : 8}
      hideAway={touch}
    >
      {list.map((spec) => {
        const disabled = spec.can ? !spec.can(editor, state) : false;
        return (
          <IconButton
            key={spec.id}
            icon={spec.icon}
            glyph={spec.glyph}
            label={spec.label}
            {...(disabled ? { "aria-disabled": true } : {})}
            {...(spec.shortcut ? { shortcut: formatShortcut(spec.shortcut) } : {})}
            {...(spec.pressed ? { pressed: spec.pressed(state) } : {})}
            tabIndex={-1}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              if (disabled) return;
              spec.run(editor, { openLink });
              if (spec.id !== "link") editor.focus();
            }}
          />
        );
      })}
    </Overlay>
  );
}
