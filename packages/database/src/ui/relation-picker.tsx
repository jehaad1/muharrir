import { Popover } from "@muharrir/react";
import { useEffect, useMemo, useState } from "react";
import type { CellValue, Field, RowQuery } from "../model.ts";
import { rowTitle } from "../relations.ts";
import type { CommitMove } from "./cell-editor.tsx";
import { useDatabaseUI } from "./context.tsx";
import { useRows, useSchemaState } from "./hooks.ts";

/** Props of {@link RelationEditor}. */
export interface RelationEditorProps {
  readonly field: Extract<Field, { type: "relation" }>;
  readonly value: CellValue;
  readonly anchor: HTMLElement | null;
  /** `undefined` = nothing changed. */
  readonly onCommit: (value: CellValue | undefined, move: CommitMove) => void;
  readonly onCancel: () => void;
}

/** Rows offered at once (the list is searched, never paged through). */
const SHOWN = 30;

/**
 * Chooser for a relation cell: a searchable listbox over the rows of the related database. Arrow keys move, Enter
 * toggles (a to-one relation commits straight away), Escape closes. Titles come from the related schema, so no extra
 * request is needed for rows the list already shows.
 */
export function RelationEditor({
  field,
  value,
  anchor,
  onCommit,
  onCancel,
}: RelationEditorProps): React.JSX.Element {
  const { t, dir, adapter, titles, ctx } = useDatabaseUI();
  const single = field.multiple === false;
  const initial = useMemo(() => (Array.isArray(value) ? value.map(String) : []), [value]);
  const [selected, setSelected] = useState<readonly string[]>(initial);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const target = useSchemaState(adapter, field.target);
  const rowQuery = useMemo<RowQuery>(
    () => ({ limit: SHOWN, ...(query.trim() !== "" ? { search: query.trim() } : {}) }),
    [query],
  );
  const { page, loading } = useRows(adapter, field.target, rowQuery);
  const options = useMemo(() => {
    if (typeof target !== "object") return [];
    return (page?.rows ?? []).map((r) => ({ id: r.id, title: rowTitle(target, r, ctx) }));
  }, [page, target, ctx]);
  // Remember what the list shows so the chips in the cell resolve without another request.
  useEffect(() => {
    if (options.length > 0)
      titles.remember(field.target, Object.fromEntries(options.map((o) => [o.id, o.title])));
  }, [options, titles, field.target]);
  useEffect(() => titles.request(field.target, selected), [titles, field.target, selected]);
  const changed = JSON.stringify(selected) !== JSON.stringify(initial);
  const close = (): void =>
    changed ? onCommit(selected.length > 0 ? selected : null, "stay") : onCancel();
  const toggle = (id: string): void => {
    if (single) {
      onCommit(selected[0] === id ? null : [id], "stay");
      return;
    }
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  };
  const listId = `muharrir-db-rows-${field.id}`;
  return (
    <Popover
      anchor={anchor}
      open
      dir={dir}
      label={field.name}
      placement="bottom-start"
      onDismiss={close}
    >
      <div className="muharrir-db-picker">
        <input
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={options.length > 0 ? `${listId}-${active}` : undefined}
          className="muharrir-db-input"
          value={query}
          placeholder={t("database.cell.findRow")}
          aria-label={t("database.cell.findRow")}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              const n = options.length;
              setActive((a) => (n === 0 ? 0 : (a + (e.key === "ArrowDown" ? 1 : -1) + n) % n));
            } else if (e.key === "Enter") {
              e.preventDefault();
              const o = options[active];
              if (o) toggle(o.id);
            } else if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              close();
            }
          }}
        />
        <div
          role="listbox"
          id={listId}
          aria-multiselectable={!single}
          aria-busy={loading}
          className="muharrir-db-picker__list"
        >
          {options.map((o, i) => (
            <div
              key={o.id}
              role="option"
              id={`${listId}-${i}`}
              aria-selected={selected.includes(o.id)}
              tabIndex={-1}
              className="muharrir-db-picker__item"
              data-active={i === active ? "" : undefined}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => toggle(o.id)}
              onKeyDown={undefined}
            >
              <span className="muharrir-db-chip muharrir-db-chip--row" data-color="gray">
                {o.title}
              </span>
              {selected.includes(o.id) ? <span aria-hidden="true">✓</span> : null}
            </div>
          ))}
          {options.length === 0 && !loading ? (
            <div className="muharrir-db-picker__empty">{t("database.cell.noRows")}</div>
          ) : null}
        </div>
      </div>
    </Popover>
  );
}
