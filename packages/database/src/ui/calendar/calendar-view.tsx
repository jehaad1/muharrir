import { Icon } from "@muharrir/react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { CellValue, Row } from "../../model.ts";
import { cellOf, cellText, dateText } from "../../values.ts";
import {
  type CalEvent,
  type CalendarSystem,
  calendarFor,
  DAY,
  dayStart,
  isoDay,
  layoutWeek,
  overflowOf,
  shiftDateCell,
  shiftMonth,
  spanOfCell,
  weekStartFor,
} from "../../view/calendar-math.ts";
import { LANE_COARSE, LANE_FINE, linesFor } from "../../view/event-lines.ts";
import { configString, setConfig, titleFieldOf } from "../../view/model.ts";
import { dayRangeCell, timeRangeCell } from "../../view/range-create.ts";
import { slotToIso, timedSpanOf, viewerZone, zoneClock } from "../../view/time-math.ts";
import { useDatabaseUI } from "../context.tsx";
import { useCoarsePointer } from "../hooks.ts";
import type { ViewProps } from "../view-props.ts";
import { CalendarHead } from "./calendar-head.tsx";
import { EventPopover } from "./event-popover.tsx";
import { MoreList } from "./more-list.tsx";
import { TimeGrid } from "./time-grid.tsx";
import { useCalendarDrag } from "./use-calendar-drag.ts";
import { useCalendarRange } from "./use-calendar-range.ts";
import { useDayRange } from "./use-day-range.ts";
import { useTimeEvents } from "./use-time-events.ts";
import { Words } from "./words.tsx";

type Mode = "month" | "week" | "day";
interface Event extends CalEvent {
  readonly row: Row;
}
const MAX_LANES = { month: 3, week: 8, day: 12 } as const;
const SYSTEMS: readonly CalendarSystem[] = [
  "gregory",
  "islamic-umalqura",
  "persian",
  "hebrew",
  "buddhist",
];

/**
 * The calendar: month / week / day grids in the Gregorian or another `Intl` calendar (Hijri, Persian, …), week start
 * per locale, multi-day events as bars, "+N more", drag to another day, Alt+Arrow keyboard rescheduling, an event
 * popover (touch rescheduling) and a "no date" list. RTL mirrors the grid and the navigation arrows.
 */
export function CalendarView({ rows }: ViewProps): React.JSX.Element {
  const ui = useDatabaseUI();
  const { view, fields, t, ctx, dir, editView, can, history, announce, onOpenRow } = ui;
  const dateFields = fields.filter(
    (f) => f.type === "date" || f.type === "createdAt" || f.type === "updatedAt",
  );
  const dateField = fields.find((f) => f.id === configString(view, "dateField")) ?? dateFields[0];
  const mode: Mode =
    (["month", "week", "day"] as const).find((m) => m === configString(view, "mode")) ?? "month";
  const calendar = calendarFor(configString(view, "calendar"));
  const weekStart = weekStartFor(
    ctx.locale,
    typeof view.config?.["weekStart"] === "number" ? view.config["weekStart"] : undefined,
  );
  const title = titleFieldOf(fields);
  const zone = configString(view, "timeZone") ?? viewerZone();
  const [anchor, setAnchor] = useState(() => dayStart(ctx.now));
  const [popover, setPopover] = useState<{ row: Row; anchor: HTMLElement } | null>(null);
  const [more, setMore] = useState<{ day: number; anchor: HTMLElement } | null>(null);
  const editable = can("updateRow") && !ui.readOnly && dateField?.type === "date";
  const [pending, setPending] = useState<string | null>(null);
  const coarse = useCoarsePointer();

  const gridWanted =
    mode !== "month" && dateField?.type === "date" && dateField.includeTime === true;
  const { events, timed, undated } = useMemo(() => {
    const evs: Event[] = [];
    const slots: (Event & { from: number; to: number })[] = [];
    let none = 0;
    for (const row of rows) {
      const value = dateField ? (cellOf(row, dateField, ctx) as CellValue) : null; // as-ok: formula errors yield no span
      const span = value === null ? null : spanOfCell(value, zone);
      if (!span || value === null) {
        none++;
        continue;
      }
      // Week and day show timed events on the hour grid; everything else (all-day, multi-day) stays a bar.
      const slot = mode !== "month" ? timedSpanOf(value, zone) : null;
      if (slot) slots.push({ id: row.id, ...span, row, from: slot.from, to: slot.to });
      else evs.push({ id: row.id, ...span, row });
    }
    return { events: evs, timed: slots, undated: none };
  }, [rows, dateField, ctx, mode, zone]);
  const showGrid = mode !== "month" && (gridWanted || timed.length > 0);
  const lane = coarse ? LANE_COARSE : LANE_FINE;
  const metrics = showGrid ? { ...lane, foot: 0 } : lane; // above an hour grid the week row ends at its last lane
  // Without a grid every event is a bar again (timed ones included).
  const barEvents = useMemo(
    () => (showGrid ? events : [...events, ...timed.map(({ from: _f, to: _t, ...e }) => e)]),
    [showGrid, events, timed],
  );

  const drag = useCalendarDrag({
    enabled: editable,
    onDrop: (id, days) => {
      const row = rows.find((r) => r.id === id);
      if (!row || !dateField) return;
      const next = shiftDateCell((row.values[dateField.id] ?? null) as CellValue, days);
      void history.updateRow(row, { [dateField.id]: next }).then(() =>
        announce(
          t("database.calendar.moved", {
            date: fmtDay(typeof next === "string" ? next : (next as { start: string }).start),
          }),
        ),
      ); // as-ok: shifted cell
    },
  });
  const fmtDay = (iso: string): string => dateText(iso.slice(0, 10), ctx.locale, false);
  const fmtRange = (e: Event): string =>
    e.start === e.end
      ? fmtDay(isoDay(e.start))
      : `${fmtDay(isoDay(e.start))} – ${fmtDay(isoDay(e.end))}`;

  const { weeks, heading } = useCalendarRange(mode, anchor, calendar, weekStart);
  const [weekdayFmt, letterFmt] = (["short", "narrow"] as const).map(
    (weekday) => new Intl.DateTimeFormat(ctx.locale, { weekday, timeZone: "UTC" }),
  );
  const dayNumFmt = new Intl.DateTimeFormat(`${ctx.locale}-u-ca-${calendar}`, {
    day: "numeric",
    timeZone: "UTC",
  });
  const step = (s: -1 | 1): void =>
    setAnchor((a) =>
      mode === "month" ? shiftMonth(a, calendar, s) : a + s * (mode === "week" ? 7 : 1) * DAY,
    );
  const set = (key: string, value: unknown): void => editView(setConfig(view, key, value));
  const nowClock = zoneClock(ctx.now, zone);
  const today = nowClock.day;

  const gridRef = useRef<HTMLDivElement>(null);
  const [refocus, setRefocus] = useState<string | null>(null);
  useEffect(() => {
    if (!refocus) return;
    const el = gridRef.current?.querySelector<HTMLElement>(`[data-event="${CSS.escape(refocus)}"]`);
    if (el) {
      el.focus();
      setRefocus(null);
    }
  });
  // Undo / redo applies asynchronously and re-creates the event's element; while that is pending, focus that was lost
  // to the page goes back to the same event so the next Ctrl+Z still reaches the grid.
  const undoFocus = useRef<{ id: string; until: number } | null>(null);
  useEffect(() => {
    const pending = undoFocus.current;
    if (!pending) return;
    const root = gridRef.current;
    if (Date.now() > pending.until || !root) {
      undoFocus.current = null;
      return;
    }
    const active = root.ownerDocument.activeElement;
    if (active && active !== root.ownerDocument.body) return; // focus is somewhere on purpose
    root.querySelector<HTMLElement>(`[data-event="${CSS.escape(pending.id)}"]`)?.focus();
  });
  const move = (e: Event, days: number): void => {
    if (!dateField || !editable) return;
    setRefocus(e.id);
    void history.updateRow(e.row, {
      [dateField.id]: shiftDateCell((e.row.values[dateField.id] ?? null) as CellValue, days),
    });
  };
  const zoneFieldId = configString(view, "zoneField");
  const zoneField = zoneFieldId ? fields.find((f) => f.id === zoneFieldId) : undefined;
  const { fmtTime, moveTime, resizeTime, timeDrag, timeItems } = useTimeEvents({
    zoneField,
    rows,
    timed,
    dateField,
    editable,
    zone,
    title,
    fmtDay,
    setRefocus,
  });
  const add = (day: number, minutes?: number): void => {
    if (!dateField || !can("createRow") || ui.readOnly) return;
    const stored =
      minutes !== undefined && dateField.type === "date" && dateField.includeTime
        ? slotToIso(day, minutes, zone)
        : isoDay(day);
    void history.createRow({ [dateField.id]: stored }).then((id) => {
      setPending(id);
      announce(t("database.row.added"));
    });
  };
  const canRange = ui.cap.createRange && can("createRow") && !ui.readOnly;
  const createCell = (cell: CellValue): void => {
    if (!dateField) return;
    void history.createRow({ [dateField.id]: cell }).then((id) => {
      setPending(id);
      announce(t("database.row.added"));
    });
  };
  const dayRange = useDayRange({
    enabled: canRange,
    onCreate: (from, to) => createCell(dayRangeCell(from, to)),
  });
  const pendingEvent = pending
    ? (barEvents.find((e) => e.id === pending) ?? timed.find((e) => e.id === pending))
    : undefined;
  // A just-added event opens its popover; when the lane limit hides it, the popover anchors to its day cell.
  useEffect(() => {
    if (!pendingEvent) return;
    const root = gridRef.current;
    const el =
      root?.querySelector<HTMLElement>(`[data-event="${CSS.escape(pendingEvent.id)}"]`) ??
      root?.querySelector<HTMLElement>(`[data-day="${pendingEvent.start}"]`);
    if (el) {
      setPopover({ row: pendingEvent.row, anchor: el });
      setPending(null);
    }
  }, [pendingEvent]);

  if (!dateField)
    return <div className="muharrir-db-empty">{t("database.calendar.chooseField")}</div>;

  return (
    <div
      className="muharrir-db-calendar"
      data-mode={mode}
      data-timegrid={showGrid ? "" : undefined}
    >
      <CalendarHead
        mode={mode}
        heading={heading}
        dateField={dateField}
        dateFields={dateFields}
        calendar={calendar}
        systems={SYSTEMS}
        onStep={step}
        onToday={() => setAnchor(today)}
        onSet={set}
      />
      <div
        ref={gridRef}
        className="muharrir-db-cal-grid"
        role="grid"
        aria-label={heading}
        aria-describedby="muharrir-db-cal-hint"
        onKeyDownCapture={(e) => {
          // Undo / redo re-creates the event's element: remember which one had focus so it can take it back.
          if ((e.ctrlKey || e.metaKey) && ["z", "y"].includes(e.key.toLowerCase())) {
            const id = (e.target as HTMLElement)
              .closest?.("[data-event]")
              ?.getAttribute("data-event"); // as-ok: keyboard targets are elements
            if (id) undoFocus.current = { id, until: Date.now() + 1500 };
          }
        }}
        data-cols={weeks[0]?.length ?? 7}
      >
        <span id="muharrir-db-cal-hint" className="muharrir-sr-only">
          {t("database.calendar.hint")}
          {showGrid ? ` ${t("database.calendar.timeHint")}` : ""}
        </span>
        <div role="row" className="muharrir-db-cal-weekdays">
          {(weeks[0] ?? []).map((d) => (
            <div
              key={d.ms}
              role="columnheader"
              className="muharrir-db-cal-wd"
              data-letter={letterFmt?.format(d.ms)}
            >
              <span className="muharrir-db-cal-wd__name">{weekdayFmt?.format(d.ms)}</span>
            </div>
          ))}
        </div>
        {weeks.map((week) => {
          const first = week[0]?.ms ?? 0;
          const segments = layoutWeek(barEvents, first, week.length);
          const limit = MAX_LANES[mode];
          const over = overflowOf(segments, limit, week.length);
          const lanes = Math.min(
            limit,
            segments.reduce((n, s) => Math.max(n, s.lane + 1), 0),
          );
          return (
            <div
              key={first}
              role="row"
              className="muharrir-db-cal-week"
              style={{
                gridTemplateColumns: `repeat(${week.length}, minmax(0, 1fr))`,
                // Room for the date, every visible lane and the "+N more" line.
                ["--muharrir-cal-lanes" as string]: Math.max(1, lanes),
              }}
            >
              {week.map((d, i) => (
                <div
                  key={d.ms}
                  role="gridcell"
                  data-day={d.ms}
                  className="muharrir-db-cal-day"
                  data-out={d.inMonth ? undefined : ""}
                  data-today={d.ms === today ? "" : undefined}
                  data-drop={drag.hover === d.ms ? "" : undefined}
                  data-range={
                    dayRange.range &&
                    d.ms >= Math.min(dayRange.range.from, dayRange.range.to) &&
                    d.ms <= Math.max(dayRange.range.from, dayRange.range.to)
                      ? ""
                      : undefined
                  }
                  onPointerDown={(ev) => dayRange.start(d.ms, ev)}
                >
                  <span className="muharrir-db-cal-num">{dayNumFmt.format(d.ms)}</span>
                  {can("createRow") && !ui.readOnly ? (
                    <button
                      type="button"
                      tabIndex={-1}
                      className="muharrir-db-cal-add"
                      aria-label={t("database.calendar.addOn", { date: fmtDay(isoDay(d.ms)) })}
                      onClick={() => add(d.ms)}
                    >
                      <Icon name="plus" />
                    </button>
                  ) : null}
                  {segments
                    .filter((s) => s.lane < limit && s.startCol === i)
                    .map((s) => {
                      const e = s.event;
                      const label = title ? cellText(title, cellOf(e.row, title, ctx), ctx) : "";
                      return (
                        <button
                          key={`${e.id}:${first}`}
                          type="button"
                          data-event={e.id}
                          className="muharrir-db-cal-event"
                          data-open-start={s.openStart ? "" : undefined}
                          data-open-end={s.openEnd ? "" : undefined}
                          data-dragging={drag.draggingId === e.id ? "" : undefined}
                          style={{
                            ["--muharrir-cal-span" as string]: s.endCol - s.startCol + 1,
                            ["--muharrir-cal-lane" as string]: s.lane,
                            ["--muharrir-cal-lines" as string]: linesFor(
                              s,
                              segments,
                              Math.max(1, lanes),
                              (c) => (over[c]?.length ?? 0) > 0,
                              metrics,
                            ),
                          }}
                          aria-label={t("database.calendar.event", {
                            title: label || t("database.board.cardTitle"),
                            range: fmtRange(e),
                          })}
                          onPointerDown={(ev) => drag.start(e.id, Math.max(e.start, first), ev)}
                          onClick={(ev) => {
                            if (drag.wasDragged()) return;
                            if (onOpenRow) onOpenRow(e.id);
                            else setPopover({ row: e.row, anchor: ev.currentTarget });
                          }}
                          onKeyDown={(ev) => {
                            if (
                              ev.altKey &&
                              editable &&
                              ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(ev.key)
                            ) {
                              ev.preventDefault();
                              const fwd = dir === "rtl" ? -1 : 1;
                              move(
                                e,
                                ev.key === "ArrowRight"
                                  ? fwd
                                  : ev.key === "ArrowLeft"
                                    ? -fwd
                                    : ev.key === "ArrowDown"
                                      ? 7
                                      : -7,
                              );
                            } else if (ev.key === "F2" || (ev.key === "Enter" && onOpenRow)) {
                              ev.preventDefault();
                              setPopover({ row: e.row, anchor: ev.currentTarget });
                            } else if (ev.key === "Delete" && can("deleteRow") && !ui.readOnly)
                              void history.deleteRows([e.row]);
                          }}
                        >
                          {label ? (
                            <Words text={label} />
                          ) : (
                            <span className="muharrir-db-muted">
                              {t("database.board.cardTitle")}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  {(over[i]?.length ?? 0) > 0 ? (
                    <button
                      type="button"
                      className="muharrir-db-cal-more"
                      onClick={(ev) => setMore({ day: d.ms, anchor: ev.currentTarget })}
                    >
                      {t("database.calendar.more", { count: over[i]?.length ?? 0 })}
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          );
        })}
        {showGrid ? (
          <TimeGrid
            days={weeks[0]?.map((d) => d.ms) ?? []}
            items={timeItems}
            today={today}
            nowMinutes={nowClock.minutes}
            editable={editable}
            canCreate={
              can("createRow") &&
              !ui.readOnly &&
              dateField.type === "date" &&
              dateField.includeTime === true
            }
            drag={timeDrag}
            fmtTime={fmtTime}
            fmtDay={(d) => fmtDay(isoDay(d))}
            onOpen={(row, anchorEl) => setPopover({ row, anchor: anchorEl })}
            onMove={moveTime}
            onResize={resizeTime}
            onAdd={add}
            {...(canRange && dateField.type === "date" && dateField.includeTime
              ? {
                  onCreateRange: (day: number, from: number, to: number) =>
                    createCell(timeRangeCell(day, from, to, zone)),
                }
              : {})}
            onDelete={(row) => void history.deleteRows([row])}
          />
        ) : null}
      </div>
      {undated > 0 ? (
        <p className="muharrir-db-muted muharrir-db-cal-undated">
          {t("database.calendar.undated", { count: undated })}
        </p>
      ) : null}
      {popover && dateField ? (
        <EventPopover
          row={popover.row}
          anchor={popover.anchor}
          title={title}
          dateFields={[dateField]}
          onClose={() => setPopover(null)}
        />
      ) : null}
      {more ? (
        <MoreList
          day={more.day}
          anchor={more.anchor}
          events={barEvents.filter((e) => e.start <= more.day && e.end >= more.day)}
          title={title}
          fmt={fmtDay}
          onPick={(row, anchorEl) => {
            setMore(null);
            setPopover({ row, anchor: anchorEl });
          }}
          onClose={() => setMore(null)}
        />
      ) : null}
    </div>
  );
}
