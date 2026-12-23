import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useEditorContext } from "../context/editor-context.tsx";
import { Icon } from "../ui/icons.tsx";
import { Modal } from "../ui/modal.tsx";
import { matchesShortcut } from "../ui/shortcut.ts";
import { buildCommands, type CommandGroup, type CommandItem, filterCommands } from "./commands.ts";

/** Props of {@link CommandPalette}. */
export interface CommandPaletteProps {
  /** Chord that opens it (default `Mod-Alt-k`; `Mod-k` is the link dialog and `Mod-/` the block menu). */
  readonly shortcut?: string;
  /** Open as soon as it mounts (the lazy gate saw the chord before this chunk had loaded). */
  readonly initialOpen?: boolean;
  /** Extra commands (AI actions, host actions, database tools…). */
  readonly commands?: readonly CommandItem[];
}

const GROUP_ORDER: readonly CommandGroup[] = ["format", "insert", "edit", "navigate", "custom"];

/**
 * Searchable list of everything the editor can do: formatting, insert/turn-into blocks, undo/redo,
 * find, "go to heading", plus host commands. Same interaction grammar as the slash menu (type to filter, arrows,
 * `Enter`, `Esc`); locale-aware matching; runs against the selection the editor had when it was opened.
 */
export function CommandPalette({
  shortcut = "Mod-Alt-k",
  initialOpen = false,
  commands,
}: CommandPaletteProps): React.JSX.Element | null {
  const { editor, rootRef, openFind, openLink, announce, ui } = useEditorContext();
  const extra = commands ?? ui?.palette?.add;
  const slash = ui?.slash;
  const [open, setOpen] = useState(initialOpen);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const onKey = (e: KeyboardEvent): void => {
      if (!matchesShortcut(e, shortcut)) return;
      e.preventDefault();
      e.stopPropagation();
      setQuery("");
      setActive(0);
      setOpen(true);
    };
    root.addEventListener("keydown", onKey);
    return () => root.removeEventListener("keydown", onKey);
  }, [rootRef, shortcut]);

  const all = useMemo(
    () =>
      open ? buildCommands(editor, { openFind, openLink, slash, ...(extra ? { extra } : {}) }) : [],
    [open, editor, openFind, openLink, extra, slash],
  );
  const items = useMemo(() => {
    const found = filterCommands(all, query);
    // Without a query the list is grouped in a fixed order; with one, relevance order is kept.
    return query.trim() === ""
      ? GROUP_ORDER.flatMap((g) => found.filter((i) => i.group === g))
      : found;
  }, [all, query]);
  const index = Math.min(active, Math.max(0, items.length - 1));

  useEffect(() => {
    if (open) announce(editor.t.t("palette.results", { count: items.length }));
  }, [open, items.length, editor, announce]);

  const close = (): void => {
    setOpen(false);
    editor.focus();
  };
  const run = (item: CommandItem): void => {
    setOpen(false);
    editor.focus();
    // After focus is back (and the modal is gone) so the command sees the editor's own selection.
    queueMicrotask(() => item.run(editor));
  };
  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>): void => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((index + step + items.length) % Math.max(1, items.length));
    } else if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      setActive(e.key === "Home" ? 0 : Math.max(0, items.length - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const item = items[index];
      if (item) run(item);
    }
  };

  const rows: React.ReactNode[] = [];
  let lastGroup: CommandGroup | null = null;
  items.forEach((item, i) => {
    if (query.trim() === "" && item.group !== lastGroup) {
      lastGroup = item.group;
      rows.push(
        <div key={`g-${item.group}`} className="muharrir-palette-group" role="presentation">
          {editor.t.t(`palette.group.${item.group}`)}
        </div>,
      );
    }
    rows.push(
      <div
        key={item.id}
        id={`${listId}-${i}`}
        role="option"
        tabIndex={-1}
        aria-selected={i === index}
        className="muharrir-menu-item"
        data-highlighted={i === index}
        ref={(el) => {
          if (i === index) el?.scrollIntoView?.({ block: "nearest" });
        }}
        onMouseMove={() => setActive(i)}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => run(item)}
        // Keyboard operation is the combobox input (`aria-activedescendant`), not the options themselves.
        onKeyDown={undefined}
      >
        {item.icon ? <Icon name={item.icon} /> : <span className="muharrir-palette-noicon" />}
        <span className="muharrir-palette-label">{item.label}</span>
        {item.pressed ? (
          <span className="muharrir-menu-hint">{editor.t.t("palette.on")}</span>
        ) : null}
        {item.shortcut ? (
          <kbd className="muharrir-kbd" dir="ltr">
            {item.shortcut}
          </kbd>
        ) : null}
      </div>,
    );
  });

  return (
    <Modal
      open={open}
      label={editor.t.t("palette.title")}
      onClose={close}
      className="muharrir-palette"
    >
      <input
        ref={(el) => {
          input.current = el;
          el?.focus();
        }}
        type="text"
        role="combobox"
        aria-expanded="true"
        aria-controls={listId}
        aria-activedescendant={items[index] ? `${listId}-${index}` : undefined}
        aria-autocomplete="list"
        autoComplete="off"
        spellCheck={false}
        className="muharrir-palette-input"
        placeholder={editor.t.t("palette.placeholder")}
        aria-label={editor.t.t("palette.title")}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
        }}
        onKeyDown={onKeyDown}
      />
      <div
        id={listId}
        role="listbox"
        aria-label={editor.t.t("palette.title")}
        className="muharrir-palette-list"
      >
        {items.length === 0 ? (
          <div className="muharrir-menu-empty" role="presentation">
            {editor.t.t("palette.empty")}
          </div>
        ) : (
          rows
        )}
      </div>
    </Modal>
  );
}
