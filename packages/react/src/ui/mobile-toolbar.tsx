import type { ActiveState, MuharrirEditor } from "@muharrir/core";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { caretChain, selectedBlock } from "../blocks/caret-block.ts";
import { type DragSession, startBlockDrag } from "../blocks/drag-engine.ts";
import { useEditorContext } from "../context/editor-context.tsx";
import { rectOf } from "../geometry/autoscroll.ts";
import { pickHandleTarget } from "../geometry/handle-anchor.ts";
import { useBlockSize, useViewport } from "../geometry/viewport.ts";
import { useWholeItems } from "../geometry/whole-items.ts";
import { useActiveState, useEditorState } from "../hooks/use-editor-state.ts";
import { mobileContext } from "./mobile-context.ts";
import { IconButton, Separator } from "./primitives.tsx";
import { CellColor, TABLE_ACTION_GROUPS } from "./table-controls.tsx";
import { TOOLBAR_ITEMS, type ToolbarItemId, type ToolbarMenuId } from "./toolbar-items.ts";

type Item = Exclude<ToolbarItemId, ToolbarMenuId>;

// module-state-ok: immutable item tables
const TEXT: readonly (Item | "|")[] = [
  "bold",
  "italic",
  "underline",
  "|",
  "bulletList",
  "orderedList",
  "taskList",
  "|",
  "link",
  "|",
  "undo",
  "redo",
];
// module-state-ok: immutable item tables
const SELECTION: readonly (Item | "|")[] = [
  "bold",
  "italic",
  "underline",
  "strike",
  "code",
  "|",
  "link",
  "highlight",
  "|",
  "comment",
];

/** Props of {@link MobileToolbar}. */
export interface MobileToolbarProps {
  /** Show even without a coarse pointer (demos, tests, desktop webviews). */
  readonly force?: boolean;
  /** Carry the block handle (tap: the block menu, drag: move the block). `<Editor>` sets it when it has block controls. */
  readonly blocks?: boolean;
}

/**
 * Touch toolbar docked above the on-screen keyboard. It follows `visualViewport` (iOS keeps the layout viewport
 * full height under the keyboard; Android resizes it — both end up directly above the keyboard), reserves its height
 * as the caret's scroll margin, and never takes focus from the editor (so the keyboard stays up).
 */
export function MobileToolbar({
  force = false,
  blocks = false,
}: MobileToolbarProps): React.JSX.Element | null {
  const { editor, rootRef, portalHost, openLink, dir, classNames } = useEditorContext();
  const win = rootRef.current?.ownerDocument.defaultView ?? null;
  const viewport = useViewport(win);
  const state = useActiveState();
  const sel = useEditorState(editor, (e) => ({
    focused: e.isFocused,
    editable: e.isEditable,
    empty: e.selection.range().blank,
    context: mobileContext(e, { empty: e.selection.range().blank }),
  }));
  /** A menu of the toolbar's own has the focus: the toolbar it hangs from stays. */
  const [menuOpen, setMenuOpen] = useState(false);
  const open = sel.editable && (sel.focused || menuOpen);
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const height = useBlockSize(el);
  const [row, setRow] = useState<HTMLDivElement | null>(null);
  useWholeItems(row, sel.context);
  useEffect(() => {
    const root = rootRef.current;
    if (open && root) setHost(portalHost(root).element);
  }, [open, rootRef, portalHost]);
  useEffect(() => {
    if (!open || !editor.isMounted) return;
    const covered = height + viewport.keyboardInset;
    editor.setScrollMargin({ top: 5, bottom: covered + 5 });
    // The end of the document must be able to scroll above the toolbar: reserve its space below the content.
    const root = rootRef.current;
    root?.style.setProperty("--muharrir-scroll-pad-end", `${covered}px`);
    return () => {
      editor.setScrollMargin({ top: 5, bottom: 5 });
      root?.style.removeProperty("--muharrir-scroll-pad-end");
    };
  }, [open, editor, rootRef, height, viewport.keyboardInset]);
  if (!open || !host || (!force && viewport.height === 0)) return null;

  const run = (fn: () => void) => ({
    // The editor keeps focus (and the keyboard stays up) while a control is pressed.
    onMouseDown: (e: { preventDefault(): void }) => e.preventDefault(),
    onClick: fn,
  });
  const style = { "--muharrir-keyboard-inset": `${viewport.keyboardInset}px` } as CSSProperties; // as-ok: CSS custom property carrier
  const items = sel.context === "selection" ? SELECTION : TEXT;
  return createPortal(
    <div
      ref={setEl}
      className={["muharrir-mobile-toolbar", classNames?.mobileToolbar].filter(Boolean).join(" ")}
      role="toolbar"
      aria-label={editor.t.t("mobile.toolbar")}
      data-context={sel.context}
      data-ready=""
      dir={dir}
      style={style}
    >
      {blocks ? <BlockGrip dock={el} host={host} /> : null}
      <div ref={setRow} className="muharrir-mobile-scroll">
        {sel.context === "table" ? <TableItems editor={editor} onMenu={setMenuOpen} /> : null}
        {sel.context === "text" ? (
          <IconButton
            icon="plus"
            label={editor.t.t("mobile.insert")}
            {...run(() => insertSlash(editor))}
          />
        ) : null}
        {sel.context === "table" ? null : (
          <ItemRow items={items} editor={editor} state={state} openLink={openLink} run={run} />
        )}
      </div>
      <IconButton
        icon="chevron-down"
        className="muharrir-mobile-hide"
        label={editor.t.t("mobile.hideKeyboard")}
        {...run(() => editor.blur())}
      />
    </div>,
    host,
  );
}

/** Id of the block a person means by "this block" at the caret: the item, the quote or the whole table around it. */
function handleBlockId(editor: MuharrirEditor): string | null {
  return selectedBlock(editor) ?? pickHandleTarget(caretChain(editor))?.id ?? null;
}

/**
 * The block handle's place on touch: a narrow page has no margin for it, and beside the text it would lie on the words
 * (EC-HND-03). It stands for the block the caret is in.
 */
function BlockGrip({
  dock,
  host,
}: {
  readonly dock: HTMLElement | null;
  readonly host: HTMLElement;
}): React.JSX.Element {
  const { editor, dir, announce, openBlockMenu } = useEditorContext();
  const session = useRef<DragSession | null>(null);
  useEffect(() => () => session.current?.cancel("unmount"), []);
  const open = (id: string): void => {
    editor.blocks.select(id as never);
    openBlockMenu(id);
  };
  return (
    <IconButton
      icon="grip"
      label={editor.t.t("handle.drag")}
      className="muharrir-grip"
      aria-haspopup="menu"
      onMouseDown={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        const id = handleBlockId(editor);
        if (e.button !== 0 || !id) return;
        session.current = startBlockDrag(e.nativeEvent, id, {
          editor,
          host,
          rtl: dir === "rtl",
          announce,
          onClick: () => open(id),
          onEnd: () => {
            session.current = null;
          },
          floor: () => (dock ? rectOf(dock).top : Number.POSITIVE_INFINITY),
        });
      }}
      // A pointer press is handled above; this is the press of a keyboard or a screen reader.
      onClick={(e) => {
        const id = e.detail === 0 ? handleBlockId(editor) : null;
        if (id) open(id);
      }}
    />
  );
}

type Run = (fn: () => void) => {
  onMouseDown: (e: { preventDefault(): void }) => void;
  onClick: () => void;
};

function ItemRow({
  items,
  editor,
  state,
  openLink,
  run,
}: {
  readonly items: readonly (Item | "|")[];
  readonly editor: MuharrirEditor;
  readonly state: ActiveState;
  readonly openLink: () => void;
  readonly run: Run;
}): React.JSX.Element {
  let sep = 0;
  return (
    <>
      {items.map((id) => {
        if (id === "|") return <Separator key={`sep-${sep++}`} />;
        const spec = TOOLBAR_ITEMS[id];
        if (!editor.features.has(spec.feature)) return null;
        const disabled = spec.can ? !spec.can(editor, state) : false;
        return (
          <IconButton
            key={id}
            icon={spec.icon}
            label={editor.t.t(spec.label)}
            {...(spec.pressed ? { pressed: spec.pressed(state) } : {})}
            {...(spec.mirror ? { mirror: true } : {})}
            aria-disabled={disabled}
            {...run(() => {
              if (disabled) return;
              spec.run(editor, { openLink });
              if (id !== "link") editor.focus();
            })}
          />
        );
      })}
    </>
  );
}

function TableItems({
  editor,
  onMenu,
}: {
  readonly editor: MuharrirEditor;
  readonly onMenu: (open: boolean) => void;
}): React.JSX.Element {
  const ctx = useEditorState(editor, (e) => e.selection.table());
  return (
    <>
      {TABLE_ACTION_GROUPS.map((group, g) => (
        <span key={group[0]?.id} className="muharrir-toolbar-group" role="presentation">
          {g > 0 ? <Separator /> : null}
          {group.map((a) => {
            const disabled = ctx && a.enabled ? !a.enabled(ctx) : false;
            return (
              <IconButton
                key={a.id}
                icon={a.icon}
                label={editor.t.t(a.label)}
                {...(ctx && a.pressed ? { pressed: a.pressed(ctx) } : {})}
                aria-disabled={disabled}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  if (disabled) return;
                  a.run(editor);
                  editor.focus();
                }}
              />
            );
          })}
        </span>
      ))}
      {ctx?.ui.colors ? (
        <CellColor editor={editor} background={ctx.background} onOpen={onMenu} />
      ) : null}
    </>
  );
}

/** Open the `/` menu from a button: a trigger only opens at the start of a block or after whitespace. */
function insertSlash(editor: MuharrirEditor): void {
  const { from } = editor.selection.range();
  const before = from > 1 ? editor.selection.textBetween(from - 1, from) : "";
  if (before !== "" && !/\s/.test(before)) editor.commands.insertText(" ");
  editor.commands.insertText("/");
}
