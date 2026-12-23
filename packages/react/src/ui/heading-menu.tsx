import { useRef, useState } from "react";
import { useEditorContext } from "../context/editor-context.tsx";
import { useActiveState, useEditorState } from "../hooks/use-editor-state.ts";
import { Icon } from "./icons.tsx";
import { Menu, type MenuItemSpec } from "./menu.tsx";

/** Block-type picker: text and heading levels. */
export function HeadingMenu({
  levels = [1, 2, 3],
  tabIndex,
}: {
  readonly levels?: readonly (1 | 2 | 3 | 4 | 5 | 6)[];
  readonly tabIndex?: number;
}): React.JSX.Element {
  const { editor } = useEditorContext();
  const state = useActiveState();
  const t = editor.t;
  const editable = useEditorState(editor, (e) => e.isEditable, Object.is);
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const items: MenuItemSpec[] = [
    { id: "p", label: t.t("block.paragraph"), checked: state.blockType === "paragraph" },
    ...levels.map((level) => ({
      id: `h${level}`,
      label: t.t("block.heading", { level }),
      checked: state.headingLevel === level,
    })),
  ];
  const current = state.headingLevel
    ? t.t("block.heading", { level: state.headingLevel })
    : state.blockType === "paragraph"
      ? t.t("block.paragraph")
      : t.has(`block.${state.blockType}`)
        ? t.tx(`block.${state.blockType}`)
        : t.t("block.paragraph");
  const select = (id: string): void => {
    setOpen(false);
    if (id === "p") editor.commands.setParagraph();
    else editor.commands.setHeading({ level: Number(id.slice(1)) as 1 | 2 | 3 | 4 | 5 | 6 });
    editor.focus();
  };
  return (
    <>
      <button
        ref={button}
        type="button"
        className="muharrir-btn"
        data-variant="ghost"
        aria-haspopup="menu"
        aria-disabled={!editable}
        aria-expanded={open}
        {...(tabIndex === undefined ? {} : { tabIndex })}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen((o) => !o && editable)}
      >
        <span>{current}</span>
        <Icon name="chevron-down" />
      </button>
      <Menu
        open={open && editable}
        anchor={button.current}
        items={items}
        onSelect={select}
        onDismiss={() => {
          setOpen(false);
          button.current?.focus();
        }}
        placement="bottom-start"
      />
    </>
  );
}
