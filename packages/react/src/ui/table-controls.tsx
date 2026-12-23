import type { MessageKey, MuharrirEditor, TableContext } from "@muharrir/core";
import { useEffect, useMemo, useState } from "react";
import { useEditorContext } from "../context/editor-context.tsx";
import { useEditorState } from "../hooks/use-editor-state.ts";
import { applyCellColor, cellColorEntry } from "../tables/colors.ts";
import type { IconName } from "./icons.tsx";
import { Menu } from "./menu.tsx";
import { Overlay } from "./overlay.tsx";
import { IconButton, Separator } from "./primitives.tsx";

/** One table action (shared by the anchored table tools and the MobileToolbar). */
export interface TableAction {
  readonly id: string;
  readonly icon: IconName;
  readonly label: MessageKey;
  readonly run: (e: MuharrirEditor) => unknown;
  readonly pressed?: (c: TableContext) => boolean;
  readonly enabled?: (c: TableContext) => boolean;
}

const align = (value: "left" | "center" | "right"): Pick<TableAction, "run" | "pressed"> => ({
  run: (e) => e.commands.setCellAttribute("align", value),
  pressed: (c) => c.align === value,
});

/** The table actions in toolbar order (rows/columns · header/merge/split · alignment · delete). */
// module-state-ok: immutable action table
export const TABLE_ACTION_GROUPS: readonly (readonly TableAction[])[] = [
  [
    {
      id: "rowAbove",
      icon: "row-above",
      label: "table.addRowAbove",
      run: (e) => e.commands.addRowBefore(),
    },
    {
      id: "rowBelow",
      icon: "row-below",
      label: "table.addRowBelow",
      run: (e) => e.commands.addRowAfter(),
    },
    {
      id: "colBefore",
      icon: "column-before",
      label: "table.addColumnBefore",
      run: (e) => e.commands.addColumnBefore(),
    },
    {
      id: "colAfter",
      icon: "column-after",
      label: "table.addColumnAfter",
      run: (e) => e.commands.addColumnAfter(),
    },
  ],
  [
    {
      id: "delRow",
      icon: "row-delete",
      label: "table.deleteRow",
      run: (e) => e.commands.deleteRow(),
    },
    {
      id: "delCol",
      icon: "column-delete",
      label: "table.deleteColumn",
      run: (e) => e.commands.deleteColumn(),
    },
  ],
  [
    {
      id: "header",
      icon: "header-row",
      label: "table.headerRow",
      run: (e) => e.commands.toggleHeaderRow(),
      pressed: (c) => c.headerRow,
    },
    {
      id: "merge",
      icon: "merge",
      label: "table.merge",
      run: (e) => e.commands.mergeCells(),
      enabled: (c) => c.canMerge,
    },
    {
      id: "split",
      icon: "split",
      label: "table.split",
      run: (e) => e.commands.splitCell(),
      enabled: (c) => c.canSplit,
    },
  ],
  [
    { id: "alignLeft", icon: "align-start", label: "table.alignLeft", ...align("left") },
    { id: "alignCenter", icon: "align-center", label: "table.alignCenter", ...align("center") },
    { id: "alignRight", icon: "align-end", label: "table.alignRight", ...align("right") },
  ],
  [
    {
      id: "delTable",
      icon: "trash",
      label: "table.deleteTable",
      run: (e) => e.commands.deleteTable(),
    },
  ],
];

/** The cell color button and its swatches (the menu takes the focus: `onOpen` lets the bar it stands in stay). */
export function CellColor({
  editor,
  background,
  onOpen,
}: {
  readonly editor: MuharrirEditor;
  readonly background: string | null;
  readonly onOpen: (open: boolean) => void;
}): React.JSX.Element {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const show = (el: HTMLElement | null): void => {
    setAnchor(el);
    onOpen(el !== null);
  };
  const label = editor.t.t("table.cellColor");
  return (
    <>
      <IconButton
        icon="palette"
        label={label}
        tabIndex={-1}
        aria-haspopup="menu"
        onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => show(e.currentTarget)}
      />
      {anchor ? (
        <Menu
          open
          anchor={anchor}
          items={[cellColorEntry(editor, background)]}
          label={label}
          placement="bottom-start"
          offset={4}
          onDismiss={() => show(null)}
          onSelect={(id) => {
            applyCellColor(editor, id);
            show(null);
            editor.focus();
          }}
        />
      ) : null}
    </>
  );
}

/**
 * `true` from the first typed letter until the pointer moves or the selection is several cells: tools that float over
 * the page have nothing to offer meanwhile, and what they cover may be what is being read.
 */
function useTyping(editor: MuharrirEditor): boolean {
  const [typing, setTyping] = useState(false);
  const cells = useEditorState(editor, (e) => e.selection.table()?.cellSelection === true);
  useEffect(() => {
    if (!editor.isMounted) return;
    const dom = editor.tiptap.view.dom;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) setTyping(true);
    };
    const show = (): void => setTyping(false);
    dom.addEventListener("keydown", onKey);
    dom.addEventListener("pointermove", show);
    dom.addEventListener("pointerdown", show);
    return () => {
      dom.removeEventListener("keydown", onKey);
      dom.removeEventListener("pointermove", show);
      dom.removeEventListener("pointerdown", show);
    };
  }, [editor]);
  return typing && !cells;
}

/**
 * Table tools: a small toolbar anchored above the table the selection is in (rows, columns, header, merge/split,
 * alignment). Column resizing (`TableResize`) is always on, not part of this lazy chunk. Pointer-first: its buttons never take focus, so the
 * selection (and a multi-cell selection) survives a click; the keyboard has shortcuts and the commands.
 */
export function TableControls(): React.JSX.Element | null {
  const { editor } = useEditorContext();
  const ctx = useEditorState(editor, (e) => e.selection.table());
  const ui = useEditorState(editor, (e) => ({
    editable: e.isEditable,
    focused: e.isFocused,
    // A text range inside a cell belongs to the selection toolbar; table tools show for a caret or cell selection.
    textRange: !e.selection.range().empty && e.selection.table()?.cellSelection === false,
  }));
  const [colorOpen, setColorOpen] = useState(false);
  const tablePos = ctx?.tablePos ?? -1;
  const shape = ctx ? ctx.rows * 1000 + ctx.cols : -1;
  const anchor = useMemo(() => {
    // The table node view is stable for a given table; re-resolve when its position or shape changes.
    if (tablePos < 0 || shape < 0 || !editor.isMounted) return null;
    const dom = editor.tiptap.view.nodeDOM(tablePos);
    return dom instanceof Element ? dom : null;
  }, [editor, tablePos, shape]);
  const typing = useTyping(editor);
  // The color menu takes focus from the editor, so the toolbar (its anchor) stays while the menu is open.
  const visible =
    ctx !== null &&
    ui.editable &&
    anchor !== null &&
    ((ui.focused && !ui.textRange && !typing) || colorOpen);
  return (
    <Overlay
      open={visible}
      anchor={anchor}
      className="muharrir-bubble muharrir-table-tools"
      role="toolbar"
      label={editor.t.t("table.tools")}
      // Over the end of the lines above, which are the last to be read, not over their beginning.
      placement="top-end"
      offset={ctx?.ui.grips ? 26 : 8}
    >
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
                tabIndex={-1}
                {...(a.pressed && ctx ? { pressed: a.pressed(ctx) } : {})}
                {...(disabled ? { "aria-disabled": true } : {})}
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
        <span className="muharrir-toolbar-group" role="presentation">
          <Separator />
          <CellColor editor={editor} background={ctx.background} onOpen={setColorOpen} />
        </span>
      ) : null}
    </Overlay>
  );
}
