import { Popover } from "@muharrir/react";
import { useMemo, useState } from "react";
import type { Field, SelectOption } from "../model.ts";
import { foldText } from "../values.ts";
import { Chip } from "./cell-view.tsx";
import { useDatabaseUI } from "./context.tsx";

type OptionField = Extract<Field, { type: "select" | "multiSelect" }>;

/** Props of {@link OptionPicker}. */
export interface OptionPickerProps {
  readonly field: OptionField;
  /** Selected option ids. */
  readonly selected: readonly string[];
  readonly anchor: HTMLElement | null;
  /** Pick / toggle an option. Single select closes afterward (the caller decides). */
  readonly onPick: (id: string) => void;
  /** Create an option from the typed text and pick it; resolves to its id. */
  readonly onCreate?: ((label: string) => Promise<string | null>) | undefined;
  readonly onClose: () => void;
}

/**
 * Select / multi-select chooser: a searchable listbox with "Create “text”". Arrow keys move, Enter picks, Escape closes
 * (focus returns to the cell). Options whose ids were removed from the field are not listed, but stay on the cell.
 */
export function OptionPicker({
  field,
  selected,
  anchor,
  onPick,
  onCreate,
  onClose,
}: OptionPickerProps): React.JSX.Element | null {
  const { t, ctx, dir } = useDatabaseUI();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const needle = foldText(query.trim(), ctx.locale);
  const shown = useMemo(
    () =>
      field.options.filter((o) => needle === "" || foldText(o.label, ctx.locale).includes(needle)),
    [field.options, needle, ctx.locale],
  );
  const exact = field.options.some((o) => foldText(o.label, ctx.locale) === needle);
  const canCreate = onCreate !== undefined && query.trim() !== "" && !exact;
  const count = shown.length + (canCreate ? 1 : 0);
  const choose = async (index: number): Promise<void> => {
    const option: SelectOption | undefined = shown[index];
    if (option) onPick(option.id);
    else if (canCreate && onCreate) {
      const id = await onCreate(query.trim());
      if (id) onPick(id);
    }
    setQuery("");
  };
  const listId = `muharrir-db-options-${field.id}`;
  return (
    <Popover
      anchor={anchor}
      open
      dir={dir}
      label={field.name}
      placement="bottom-start"
      onDismiss={onClose}
    >
      <div className="muharrir-db-picker">
        <input
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={count > 0 ? `${listId}-${active}` : undefined}
          className="muharrir-db-input"
          value={query}
          placeholder={t("database.cell.findOption")}
          aria-label={t("database.cell.findOption")}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) =>
                count === 0 ? 0 : (a + (e.key === "ArrowDown" ? 1 : -1) + count) % count,
              );
            } else if (e.key === "Enter") {
              e.preventDefault();
              void choose(active);
            } else if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              onClose();
            }
          }}
        />
        <div
          role="listbox"
          id={listId}
          aria-multiselectable={field.type === "multiSelect"}
          className="muharrir-db-picker__list"
        >
          {shown.map((o, i) => (
            <div
              key={o.id}
              role="option"
              id={`${listId}-${i}`}
              aria-selected={selected.includes(o.id)}
              tabIndex={-1}
              className="muharrir-db-picker__item"
              data-active={i === active ? "" : undefined}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => void choose(i)}
              onKeyDown={undefined}
            >
              <Chip option={o} label={o.label} />
              {selected.includes(o.id) ? <span aria-hidden="true">✓</span> : null}
            </div>
          ))}
          {canCreate ? (
            <div
              role="option"
              id={`${listId}-${shown.length}`}
              aria-selected="false"
              tabIndex={-1}
              className="muharrir-db-picker__item"
              data-active={active === shown.length ? "" : undefined}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => void choose(shown.length)}
              onKeyDown={undefined}
            >
              {t("database.cell.createOption", { name: query.trim() })}
            </div>
          ) : null}
          {count === 0 ? (
            <div className="muharrir-db-picker__empty">{t("database.cell.noOptions")}</div>
          ) : null}
        </div>
      </div>
    </Popover>
  );
}
