import { useEffect, useRef, useState } from "react";
import type { CellValue, DateValue, Field } from "../model.ts";
import {
  colorForOption,
  dateCell,
  fromDateInput,
  nextOptionId,
  parseNumberInput,
  toDateInput,
} from "../view/input.ts";
import { useDatabaseUI } from "./context.tsx";
import { OptionPicker } from "./option-picker.tsx";
import { RelationEditor } from "./relation-picker.tsx";

/** Where focus goes after a commit. */
export type CommitMove = "down" | "right" | "left" | "stay";

/** Props of {@link CellEditor}. */
export interface CellEditorProps {
  readonly field: Field;
  readonly value: CellValue;
  /** Element the editor is attached to (option pickers anchor to it). */
  readonly anchor: HTMLElement | null;
  /** Typing into a selected cell starts the editor with that text instead of the old value. */
  readonly seed?: string | undefined;
  /** Focus the editor on mount (default true; popovers that hold other inputs pass false). */
  readonly focus?: boolean;
  /** `undefined` = nothing changed. */
  readonly onCommit: (value: CellValue | undefined, move: CommitMove) => void;
  readonly onCancel: () => void;
}

const text = (v: CellValue): string =>
  v === null || v === undefined
    ? ""
    : typeof v === "string" || typeof v === "number"
      ? String(v)
      : "";

/**
 * Inline editor for one cell, by field type. Enter commits and moves down, Tab / Shift+Tab commit and move sideways,
 * Escape cancels, blur commits. Values that do not parse (a number field) keep the old value rather than storing
 * garbage. Select-like fields open a picker; checkbox and rating are edited in place by their views.
 */
export function CellEditor(props: CellEditorProps): React.JSX.Element | null {
  const { field } = props;
  if (field.type === "select" || field.type === "multiSelect")
    return <SelectEditor {...props} field={field} />;
  if (field.type === "relation") return <RelationEditor {...props} field={field} />;
  if (field.type === "date") return <DateEditor {...props} field={field} />;
  return <TextEditor {...props} />;
}

function TextEditor({
  field,
  value,
  seed,
  onCommit,
  onCancel,
}: CellEditorProps): React.JSX.Element {
  const { t, dir } = useDatabaseUI();
  const ref = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState(seed ?? text(value));
  const done = useRef(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    if (seed === undefined) el.select();
    else el.setSelectionRange(el.value.length, el.value.length);
  }, [seed]);
  const finish = (move: CommitMove): void => {
    if (done.current) return;
    done.current = true;
    const next =
      field.type === "number" || field.type === "rating"
        ? draft.trim() === ""
          ? null
          : parseNumberInput(draft)
        : draft === ""
          ? null
          : draft;
    if (next === undefined || (field.type === "number" && draft.trim() !== "" && next === null)) {
      onCancel();
      return;
    }
    onCommit(next === (value === undefined ? null : value) ? undefined : next, move);
  };
  return (
    <input
      ref={ref}
      type="text"
      dir="auto"
      className="muharrir-db-cell-input"
      aria-label={t("database.cell.editing", { field: field.name })}
      inputMode={
        field.type === "number" || field.type === "rating"
          ? "decimal"
          : field.type === "phone"
            ? "tel"
            : field.type === "email"
              ? "email"
              : field.type === "url"
                ? "url"
                : "text"
      }
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => finish("stay")}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Enter") {
          e.preventDefault();
          finish("down");
        } else if (e.key === "Tab") {
          e.preventDefault();
          finish(e.shiftKey ? "left" : "right");
        } else if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          done.current = true;
          onCancel();
        }
      }}
      data-dir={dir}
    />
  );
}

function DateEditor({
  field,
  value,
  focus,
  onCommit,
  onCancel,
}: CellEditorProps & { field: Extract<Field, { type: "date" }> }): React.JSX.Element {
  const { t } = useDatabaseUI();
  const withTime = field.includeTime === true;
  const current =
    typeof value === "string"
      ? { start: value }
      : value && typeof value === "object" && !Array.isArray(value) && "start" in value
        ? (value as DateValue)
        : { start: "" }; // as-ok: date cell
  const [start, setStart] = useState(toDateInput(current.start, withTime));
  const [end, setEnd] = useState(toDateInput((current as DateValue).end, withTime));
  const first = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const done = useRef(false);
  useEffect(() => {
    if (focus !== false) first.current?.focus();
  }, [focus]);
  const finish = (move: CommitMove): void => {
    if (done.current) return;
    done.current = true;
    const next = dateCell(
      fromDateInput(start, withTime),
      field.range ? fromDateInput(end, withTime) : undefined,
    );
    onCommit(JSON.stringify(next) === JSON.stringify(value ?? null) ? undefined : next, move);
  };
  const type = withTime ? "datetime-local" : "date";
  return (
    <div
      ref={root}
      className="muharrir-db-date-editor"
      onBlur={(e) => {
        if (!root.current?.contains(e.relatedTarget as Node | null)) finish("stay");
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          finish("down");
        } else if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          done.current = true;
          onCancel();
        }
      }}
    >
      <input
        ref={first}
        type={type}
        className="muharrir-db-cell-input"
        aria-label={t("database.cell.start")}
        value={start}
        onChange={(e) => setStart(e.target.value)}
      />
      {field.range ? (
        <input
          type={type}
          className="muharrir-db-cell-input"
          aria-label={t("database.cell.end")}
          value={end}
          onChange={(e) => setEnd(e.target.value)}
        />
      ) : null}
    </div>
  );
}

function SelectEditor({
  field,
  value,
  anchor,
  onCommit,
  onCancel,
}: CellEditorProps & {
  field: Extract<Field, { type: "select" | "multiSelect" }>;
}): React.JSX.Element {
  const ui = useDatabaseUI();
  const multi = field.type === "multiSelect";
  const initial = Array.isArray(value)
    ? value.map(String)
    : typeof value === "string" && value !== ""
      ? [value]
      : [];
  const [selected, setSelected] = useState<readonly string[]>(initial);
  const create = async (label: string): Promise<string | null> => {
    const option = {
      id: nextOptionId(field.options),
      label,
      color: colorForOption(field.options.length),
    };
    await ui.adapter.updateSchema(ui.databaseId, [
      { op: "updateField", field: { ...field, options: [...field.options, option] } },
    ]);
    return option.id;
  };
  const changed = JSON.stringify(selected) !== JSON.stringify(initial);
  return (
    <OptionPicker
      field={field}
      selected={selected}
      anchor={anchor}
      onCreate={ui.can("editSchema") ? create : undefined}
      onClose={() =>
        multi && changed ? onCommit(selected.length > 0 ? selected : null, "stay") : onCancel()
      }
      onPick={(id) => {
        if (!multi) {
          onCommit(selected[0] === id ? null : id, "stay");
          return;
        }
        setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
      }}
    />
  );
}
