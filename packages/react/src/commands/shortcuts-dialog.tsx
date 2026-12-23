import type { KeyBinding, MessageKey } from "@muharrir/core";
import { useEffect, useMemo, useState } from "react";
import { useEditorContext } from "../context/editor-context.tsx";
import { Modal } from "../ui/modal.tsx";
import { formatShortcut, matchesShortcut } from "../ui/shortcut.ts";
import { TOOLBAR_ITEMS, type ToolbarItemId, type ToolbarMenuId } from "../ui/toolbar-items.ts";

/** Props of {@link ShortcutsDialog}. */
export interface ShortcutsDialogProps {
  /** Chord that opens it (default `Mod-Alt-h`). */
  readonly shortcut?: string;
  /** Open as soon as it mounts (the lazy gate saw the chord before this chunk had loaded). */
  readonly initialOpen?: boolean;
}

// module-state-ok: immutable lookup built once from the static toolbar table
const TOOLBAR_BY_COMMAND = new Map<string, MessageKey>(
  (
    Object.entries(TOOLBAR_ITEMS) as [
      Exclude<ToolbarItemId, ToolbarMenuId>,
      (typeof TOOLBAR_ITEMS)[Exclude<ToolbarItemId, ToolbarMenuId>],
    ][]
  ).flatMap(([, spec]) => {
    const name = `toggle${spec.feature.charAt(0).toUpperCase()}${spec.feature.slice(1)}`;
    return [[name, spec.label] as const];
  }),
);

/** A binding as a row: the localized name when the command is a toolbar action, else the declared description. */
function nameOf(binding: KeyBinding, t: (key: MessageKey) => string): string {
  const key = binding.command ? TOOLBAR_BY_COMMAND.get(binding.command) : undefined;
  return key ? t(key) : binding.description.replace(/\.$/, "");
}

/**
 * Every shortcut the editor has registered, generated from the keymap registry (so rebinding and disabled features
 * show up correctly), grouped by feature, searchable, with platform-correct key names.
 */
export function ShortcutsDialog({
  shortcut = "Mod-Alt-h",
  initialOpen = false,
}: ShortcutsDialogProps): React.JSX.Element | null {
  const { editor, rootRef } = useEditorContext();
  const [open, setOpen] = useState(initialOpen);
  const [query, setQuery] = useState("");
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const onKey = (e: KeyboardEvent): void => {
      if (!matchesShortcut(e, shortcut)) return;
      e.preventDefault();
      e.stopPropagation();
      setQuery("");
      setOpen(true);
    };
    root.addEventListener("keydown", onKey);
    return () => root.removeEventListener("keydown", onKey);
  }, [rootRef, shortcut]);

  const groups = useMemo(() => {
    if (!open) return [];
    const t = (key: MessageKey): string => editor.t.t(key);
    const q = query.trim().toLowerCase();
    const bySource = new Map<string, { name: string; keys: string }[]>();
    for (const b of editor.keymap.list()) {
      const name = nameOf(b, t);
      const keys = b.keys
        .slice(0, 2)
        .map((k) => formatShortcut(k, editor.keymap.isMac))
        .join("  /  ");
      if (q && !`${name} ${keys} ${b.source}`.toLowerCase().includes(q)) continue;
      const list = bySource.get(b.source) ?? [];
      list.push({ name, keys });
      bySource.set(b.source, list);
    }
    return [...bySource.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [open, query, editor]);

  return (
    <Modal
      open={open}
      label={editor.t.t("shortcuts.title")}
      onClose={() => {
        setOpen(false);
        editor.focus();
      }}
      className="muharrir-shortcuts"
    >
      <div className="muharrir-shortcuts-head">
        <h2 className="muharrir-shortcuts-title">{editor.t.t("shortcuts.title")}</h2>
        <button
          type="button"
          className="muharrir-btn"
          data-variant="ghost"
          onClick={() => {
            setOpen(false);
            editor.focus();
          }}
        >
          {editor.t.t("shortcuts.close")}
        </button>
      </div>
      <input
        type="search"
        className="muharrir-palette-input"
        ref={(el) => el?.focus()}
        placeholder={editor.t.t("shortcuts.search")}
        aria-label={editor.t.t("shortcuts.search")}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <section
        className="muharrir-shortcuts-body"
        aria-label={editor.t.t("shortcuts.title")}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be keyboard-reachable (axe: scrollable-region-focusable)
        tabIndex={0}
      >
        {groups.length === 0 ? (
          <div className="muharrir-menu-empty">{editor.t.t("shortcuts.empty")}</div>
        ) : null}
        {groups.map(([source, rows]) => (
          <section key={source} className="muharrir-shortcuts-group" aria-label={source}>
            <h3 className="muharrir-palette-group">{source}</h3>
            <dl>
              {rows.map((row, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: rows are a static, ordered listing
                <div key={`${row.name}-${i}`} className="muharrir-shortcuts-row">
                  <dt>{row.name}</dt>
                  <dd>
                    <kbd className="muharrir-kbd" dir="ltr">
                      {row.keys}
                    </kbd>
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </section>
    </Modal>
  );
}
