import { useEffect, useRef } from "react";
import type { Row } from "../../model.ts";
import { coverMinutes } from "../../view/cover.ts";
import { DAY_MINUTES, SNAP_MINUTES } from "../../view/time-math.ts";
import { useDatabaseUI } from "../context.tsx";
import type { TimeDragKind, TimeDragPreview } from "./use-time-drag.ts";
import { useTimeRange } from "./use-time-range.ts";
import { Words } from "./words.tsx";

/** Rendered height of one hour in CSS px. The grid sets it as a custom property, so dragging never measures layout. */
export const HOUR_PX = 48;
const HOURS = Array.from({ length: 24 }, (_, h) => h);
/** Hour the grid scrolls to when nothing is earlier (a working day starts around here). */
const WORK_START = 8;

/** An event shorter than this has height for its title only; its time stays in the label read aloud. */
const TIME_LINE_MINUTES = 60;
/**
 * Pixels of a card that stay uncovered before a later card starts on top of it. Under `TITLE_CLEAR_PX` not even the
 * title is whole (the card shows its color strip only), under `TIME_CLEAR_PX` there is no room for the time line, so
 * no text of a covered card is ever cut by the card above it.
 */
const TITLE_CLEAR_PX = 24;
const TIME_CLEAR_PX = 40;
const HOME_CLEAR_PX = 56;

/** One timed event on the grid. */
export interface TimeItem {
  readonly id: string;
  readonly row: Row;
  /** Day identity (UTC midnight of the viewer's calendar date). */
  readonly day: number;
  readonly from: number;
  readonly to: number;
  readonly label: string;
  readonly column: number;
  readonly columns: number;
  /** The event's own time ("10:00 AM New York") when its row names another zone than the view. */
  readonly home?: string;
}

/** The events of one day with the minutes after which a later event covers each (`null`: none does). */
function dayItems(
  items: readonly TimeItem[],
  day: number,
): { item: TimeItem; cover: number | null }[] {
  const mine = items.filter((i) => i.day === day);
  return mine.map((item) => ({ item, cover: coverMinutes(item, mine) }));
}

/** Props of {@link TimeGrid}. */
export interface TimeGridProps {
  readonly days: readonly number[];
  readonly items: readonly TimeItem[];
  /** Today's day identity and the minute of the day now (the "now" line). */
  readonly today: number;
  readonly nowMinutes: number;
  readonly editable: boolean;
  readonly canCreate: boolean;
  readonly drag: {
    readonly preview: TimeDragPreview | null;
    readonly hoverDay: number | null;
    readonly start: (
      kind: TimeDragKind,
      rowId: string,
      day: number,
      e: React.PointerEvent<HTMLElement>,
    ) => void;
    readonly wasDragged: () => boolean;
  };
  readonly fmtTime: (minutes: number) => string;
  readonly fmtDay: (day: number) => string;
  readonly onOpen: (row: Row, anchor: HTMLElement) => void;
  readonly onMove: (row: Row, minutes: number, days: number) => void;
  readonly onResize: (row: Row, minutes: number) => void;
  readonly onAdd: (day: number, minutes: number) => void;
  /** Drag down an empty column: create an event from `from` to `to` minutes of `day`; `undefined` = off. */
  readonly onCreateRange?: (day: number, from: number, to: number) => void;
  readonly onDelete: (row: Row) => void;
}

/**
 * The hour grid of the week and day views: one column per day, events positioned by time (overlaps cascade, a later event on top, so the title comes first: it stays readable under the next event), a
 * "now" line, click an empty slot to add, drag to move, drag the bottom edge to resize. Keyboard: `Alt+↑/↓` moves by 15
 * minutes, `Alt+Shift+↑/↓` resizes, `Alt+←/→` changes the day. All-day events live in the row above.
 */
export function TimeGrid(props: TimeGridProps): React.JSX.Element {
  const { t, dir, can } = useDatabaseUI();
  const { days, items, today, nowMinutes, editable, canCreate, drag, fmtTime, fmtDay } = props;
  const scroll = useRef<HTMLDivElement>(null);
  const earliest = items.reduce((m, i) => Math.min(m, i.from), WORK_START * 60);
  // Show the working hours (or the first event) when the grid appears; the rest is a scroll away.
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-run when the visible days change, not per event edit
  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = Math.max(0, (earliest / 60 - 0.5) * HOUR_PX);
  }, [days[0]]);
  const fwd = dir === "rtl" ? -1 : 1;
  const create = useTimeRange({
    enabled: canCreate && props.onCreateRange !== undefined,
    hourPx: HOUR_PX,
    onCreate: (day, from, to) => props.onCreateRange?.(day, from, to),
  });

  const keys = (ev: React.KeyboardEvent<HTMLButtonElement>, item: TimeItem): void => {
    if (ev.altKey && editable && ev.key.startsWith("Arrow")) {
      ev.preventDefault();
      if (ev.key === "ArrowUp" || ev.key === "ArrowDown") {
        const step = (ev.key === "ArrowDown" ? 1 : -1) * SNAP_MINUTES;
        if (ev.shiftKey) props.onResize(item.row, step);
        else props.onMove(item.row, step, 0);
      } else props.onMove(item.row, 0, (ev.key === "ArrowRight" ? 1 : -1) * fwd);
    } else if (ev.key === "F2" || ev.key === "Enter") {
      ev.preventDefault();
      props.onOpen(item.row, ev.currentTarget);
    } else if (ev.key === "Delete" && can("deleteRow")) props.onDelete(item.row);
  };

  return (
    <div className="muharrir-db-tg" style={{ ["--muharrir-tg-hour" as string]: `${HOUR_PX}px` }}>
      <div ref={scroll} className="muharrir-db-tg-scroll">
        <div
          role="row"
          className="muharrir-db-tg-body"
          style={{
            gridTemplateColumns: `var(--muharrir-tg-gutter) repeat(${days.length}, minmax(0, 1fr))`,
          }}
        >
          <div className="muharrir-db-tg-gutter" aria-hidden="true">
            {HOURS.map((h) => (
              <span
                key={h}
                className="muharrir-db-tg-hour"
                style={{ insetBlockStart: `${(h / 24) * 100}%` }}
              >
                {h === 0 ? "" : fmtTime(h * 60)}
              </span>
            ))}
          </div>
          {days.map((day) => (
            // biome-ignore lint/a11y/useKeyWithClickEvents: adding at a time is also reachable from the day's "+" button in the all-day row
            <div
              key={day}
              role="gridcell"
              aria-label={fmtDay(day)}
              data-day={day}
              data-today={day === today ? "" : undefined}
              data-drop={drag.hoverDay === day ? "" : undefined}
              className="muharrir-db-tg-col"
              onPointerDown={(ev) => create.start(day, ev)}
              onClick={(ev) => {
                if (!canCreate || ev.target !== ev.currentTarget || create.wasDragged()) return;
                const minutes = Math.min(
                  DAY_MINUTES - 30,
                  Math.floor(((ev.nativeEvent.offsetY / HOUR_PX) * 60) / 30) * 30,
                );
                props.onAdd(day, Math.max(0, minutes));
              }}
            >
              {create.range?.day === day ? (
                <div
                  className="muharrir-db-tg-range"
                  aria-hidden="true"
                  style={{
                    insetBlockStart: `${(Math.min(create.range.from, create.range.to) / DAY_MINUTES) * 100}%`,
                    blockSize: `${(Math.abs(create.range.to - create.range.from) / DAY_MINUTES) * 100}%`,
                  }}
                />
              ) : null}
              {day === today ? (
                <div
                  className="muharrir-db-tg-now"
                  aria-hidden="true"
                  style={{ insetBlockStart: `${(nowMinutes / DAY_MINUTES) * 100}%` }}
                />
              ) : null}
              {dayItems(items, day).map(({ item: i, cover }) => {
                const clear = cover === null ? Number.POSITIVE_INFINITY : (cover / 60) * HOUR_PX;
                const p = drag.preview?.id === i.id ? drag.preview : null;
                const extra = p?.kind === "resize" ? p.minutes : 0;
                const shift = p?.kind === "move" ? p.minutes : 0;
                const to = Math.max(i.from + SNAP_MINUTES, Math.min(DAY_MINUTES, i.to + extra));
                return (
                  <button
                    key={i.id}
                    type="button"
                    data-event={i.id}
                    className="muharrir-db-tg-event"
                    data-dragging={p ? "" : undefined}
                    data-cover={
                      clear < TITLE_CLEAR_PX ? "strip" : cover === null ? undefined : "text"
                    }
                    style={{
                      insetBlockStart: `${(i.from / DAY_MINUTES) * 100}%`,
                      blockSize: `${((to - i.from) / DAY_MINUTES) * 100}%`,
                      ["--muharrir-tg-col" as string]: i.column,
                      ["--muharrir-tg-cols" as string]: i.columns,
                      translate: shift === 0 ? undefined : `0 ${(shift / 60) * HOUR_PX}px`,
                    }}
                    aria-label={`${t("database.calendar.timeEvent", {
                      title: i.label || t("database.board.cardTitle"),
                      start: fmtTime(i.from),
                      end: fmtTime(i.to),
                    })}${i.home ? `, ${i.home}` : ""}`}
                    onPointerDown={(ev) => drag.start("move", i.id, i.day, ev)}
                    onClick={(ev) => {
                      if (drag.wasDragged()) return;
                      props.onOpen(i.row, ev.currentTarget);
                    }}
                    onKeyDown={(ev) => keys(ev, i)}
                  >
                    <span className="muharrir-db-tg-title" dir="auto">
                      {i.label ? (
                        <Words text={i.label} />
                      ) : (
                        <span className="muharrir-db-muted">{t("database.board.cardTitle")}</span>
                      )}
                    </span>
                    {to - i.from >= TIME_LINE_MINUTES && clear >= TIME_CLEAR_PX ? (
                      <span className="muharrir-db-tg-time">{fmtTime(i.from)}</span>
                    ) : null}
                    {i.home && to - i.from >= TIME_LINE_MINUTES && clear >= HOME_CLEAR_PX ? (
                      <span className="muharrir-db-tg-home">{i.home}</span>
                    ) : null}
                    {editable ? (
                      <span
                        className="muharrir-db-tg-resize"
                        aria-hidden="true"
                        onPointerDown={(ev) => {
                          ev.stopPropagation();
                          drag.start("resize", i.id, i.day, ev);
                        }}
                      />
                    ) : null}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
