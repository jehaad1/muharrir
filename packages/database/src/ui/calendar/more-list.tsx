import { Popover } from "@muharrir/react";
import type { Field, Row } from "../../model.ts";
import { cellOf, cellText } from "../../values.ts";
import { isoDay } from "../../view/calendar-math.ts";
import { useDatabaseUI } from "../context.tsx";

/** The "+N more" list of one calendar day. */
export function MoreList({
  day,
  anchor,
  events,
  title,
  fmt,
  onPick,
  onClose,
}: {
  day: number;
  anchor: HTMLElement;
  events: readonly { readonly id: string; readonly row: Row }[];
  title: Field | undefined;
  fmt: (iso: string) => string;
  onPick: (row: Row, el: HTMLElement) => void;
  onClose: () => void;
}): React.JSX.Element {
  const { t, dir, ctx } = useDatabaseUI();
  return (
    <Popover
      anchor={anchor}
      open
      dir={dir}
      label={t("database.calendar.moreOn", { date: fmt(isoDay(day)) })}
      onDismiss={onClose}
    >
      <ul className="muharrir-db-fieldlist muharrir-db-dialog">
        {events.map((e) => (
          <li key={e.id}>
            <button
              type="button"
              className="muharrir-btn"
              onClick={(ev) => onPick(e.row, ev.currentTarget)}
            >
              {title ? cellText(title, cellOf(e.row, title, ctx), ctx) : e.id}
            </button>
          </li>
        ))}
      </ul>
    </Popover>
  );
}
