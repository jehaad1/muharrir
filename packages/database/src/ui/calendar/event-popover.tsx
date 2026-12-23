import { Popover } from "@muharrir/react";
import { useState } from "react";
import type { CellValue, Field, Row } from "../../model.ts";
import { cellOf, cellText } from "../../values.ts";
import { CellEditor } from "../cell-editor.tsx";
import { useDatabaseUI } from "../context.tsx";

/** Props of {@link EventPopover}. */
export interface EventPopoverProps {
  readonly row: Row;
  readonly anchor: HTMLElement | null;
  readonly title: Field | undefined;
  /** The field(s) holding the event's dates (one for the calendar, start and end for the timeline). */
  readonly dateFields: readonly Field[];
  readonly onClose: () => void;
}

/** Edit an event or bar without leaving the view: title, date(s), delete, open (touch users reschedule here). */
export function EventPopover({
  row,
  anchor,
  title,
  dateFields,
  onClose,
}: EventPopoverProps): React.JSX.Element {
  const ui = useDatabaseUI();
  const { t, dir, ctx, history, can, onOpenRow, announce } = ui;
  const [draft, setDraft] = useState(title ? cellText(title, cellOf(row, title, ctx), ctx) : "");
  const editable = can("updateRow") && !ui.readOnly;
  const save = (field: Field, value: CellValue | undefined): void => {
    if (value !== undefined) void history.updateRow(row, { [field.id]: value });
  };
  return (
    <Popover anchor={anchor} open dir={dir} label={t("database.calendar.edit")} onDismiss={onClose}>
      <div className="muharrir-db-dialog">
        {title ? (
          <label className="muharrir-db-field">
            <span>{t("database.calendar.title.field")}</span>
            <input
              className="muharrir-db-input"
              dir="auto"
              value={draft}
              disabled={!editable}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={() => {
                if (draft !== cellText(title, cellOf(row, title, ctx), ctx))
                  save(title, draft === "" ? null : draft);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
              }}
            />
          </label>
        ) : null}
        {dateFields.map((f) => (
          <div key={f.id} className="muharrir-db-field">
            <span>{f.name}</span>
            {editable ? (
              <CellEditor
                field={f}
                value={(row.values[f.id] ?? null) as CellValue}
                anchor={anchor}
                focus={false}
                onCommit={(v) => save(f, v)}
                onCancel={() => undefined}
              />
            ) : (
              <span>{cellText(f, cellOf(row, f, ctx), ctx)}</span>
            )}
          </div>
        ))}
        <div className="muharrir-db-dialog__actions">
          {onOpenRow ? (
            <button
              type="button"
              className="muharrir-btn"
              onClick={() => {
                onClose();
                onOpenRow(row.id);
              }}
            >
              {t("database.row.open")}
            </button>
          ) : null}
          {can("deleteRow") && !ui.readOnly ? (
            <button
              type="button"
              className="muharrir-btn"
              onClick={() => {
                onClose();
                void history
                  .deleteRows([row])
                  .then(() => announce(t("database.row.deleted", { count: 1 })));
              }}
            >
              {t("database.row.delete")}
            </button>
          ) : null}
          <button type="button" className="muharrir-btn" data-variant="primary" onClick={onClose}>
            {t("common.close")}
          </button>
        </div>
      </div>
    </Popover>
  );
}
