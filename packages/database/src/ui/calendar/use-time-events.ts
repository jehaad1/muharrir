import { useMemo } from "react";
import type { CellValue, Field, Row } from "../../model.ts";
import { cellOf, cellText } from "../../values.ts";
import { isoDay } from "../../view/calendar-math.ts";
import { homeTime, zoneCity } from "../../view/home-zone.ts";
import { moveTimed, packColumns, resizeTimed, timedSpanOf } from "../../view/time-math.ts";
import { useDatabaseUI } from "../context.tsx";
import { HOUR_PX, type TimeItem } from "./time-grid.tsx";
import { useTimeDrag } from "./use-time-drag.ts";

/** What {@link useTimeEvents} needs from the calendar. */
export interface TimeEventsOptions {
  readonly rows: readonly Row[];
  readonly timed: readonly {
    readonly id: string;
    readonly row: Row;
    readonly start: number;
    readonly from: number;
    readonly to: number;
  }[];
  readonly dateField: Field | undefined;
  readonly editable: boolean;
  readonly zone: string;
  /** A text field holding each row's own time zone (`zoneField` view option); its start time is shown beside the grid time. */
  readonly zoneField?: Field | undefined;
  readonly title: Field | undefined;
  readonly fmtDay: (iso: string) => string;
  /** Focus returns to this event after its element is re-created by the update. */
  readonly setRefocus: (id: string) => void;
}

/** Timed-event behavior of the week / day views: formatting, move / resize through drag, keys and the grid items. */
export function useTimeEvents(o: TimeEventsOptions): {
  readonly fmtTime: (minutes: number) => string;
  readonly moveTime: (row: Row, minutes: number, days: number) => void;
  readonly resizeTime: (row: Row, minutes: number) => void;
  readonly timeDrag: ReturnType<typeof useTimeDrag>;
  readonly timeItems: readonly TimeItem[];
} {
  const { t, ctx, history, announce } = useDatabaseUI();
  const { dateField, editable, zone, rows } = o;
  const fmtTime = (minutes: number): string =>
    new Intl.DateTimeFormat(ctx.locale, { timeStyle: "short", timeZone: "UTC" }).format(
      Date.UTC(1970, 0, 1, 0, minutes),
    );
  const moveTime = (row: Row, minutes: number, days: number): void => {
    if (!dateField || !editable) return;
    o.setRefocus(row.id);
    const next = moveTimed((row.values[dateField.id] ?? null) as CellValue, minutes, days, zone);
    void history.updateRow(row, { [dateField.id]: next }).then(() => {
      const slot = timedSpanOf(next, zone);
      if (slot)
        announce(
          t("database.calendar.movedTime", {
            date: o.fmtDay(isoDay(slot.day)),
            time: fmtTime(slot.from),
          }),
        );
    });
  };
  const resizeTime = (row: Row, minutes: number): void => {
    if (!dateField || !editable) return;
    o.setRefocus(row.id);
    const next = resizeTimed((row.values[dateField.id] ?? null) as CellValue, minutes);
    void history.updateRow(row, { [dateField.id]: next }).then(() => {
      const slot = timedSpanOf(next, zone);
      if (slot) announce(t("database.calendar.resized", { time: fmtTime(slot.to) }));
    });
  };
  const timeDrag = useTimeDrag({
    enabled: editable,
    hourPx: HOUR_PX,
    onMove: (id, minutes, days) => {
      const row = rows.find((r) => r.id === id);
      if (row) moveTime(row, minutes, days);
    },
    onResize: (id, minutes) => {
      const row = rows.find((r) => r.id === id);
      if (row) resizeTime(row, minutes);
    },
  });
  const timeItems = useMemo<readonly TimeItem[]>(() => {
    const slots = packColumns(o.timed);
    const homeProps = (row: Row): { home?: string } => {
      if (!o.zoneField || !dateField) return {};
      const home = homeTime(row, o.zoneField.id, dateField.id, zone, ctx.locale);
      return home
        ? { home: t("database.calendar.homeTime", { time: home.time, zone: zoneCity(home.zone) }) }
        : {};
    };
    return o.timed.map((e) => ({
      id: e.id,
      row: e.row,
      day: e.start,
      from: e.from,
      to: e.to,
      label: o.title ? cellText(o.title, cellOf(e.row, o.title, ctx), ctx) : "",
      ...homeProps(e.row),
      column: slots.get(e.id)?.column ?? 0,
      columns: slots.get(e.id)?.columns ?? 1,
    }));
  }, [o.timed, o.title, o.zoneField, dateField, zone, ctx, t]);
  return { fmtTime, moveTime, resizeTime, timeDrag, timeItems };
}
