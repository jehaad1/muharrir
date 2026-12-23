import { IconButton } from "@muharrir/react";
import { useState } from "react";
import type { Field } from "../../model.ts";
import type { CalendarSystem } from "../../view/calendar-math.ts";
import { Choice } from "../choice.tsx";
import { useDatabaseUI } from "../context.tsx";
import { useSize } from "../hooks.ts";

const MODES = ["month", "week", "day"] as const;
/** Below this width (px) the three mode buttons become one menu, so that the pickers beside them keep their names. */
const NARROW = 330;

/** Props of {@link CalendarHead}. */
export interface CalendarHeadProps {
  readonly mode: "month" | "week" | "day";
  readonly heading: string;
  readonly dateField: Field;
  readonly dateFields: readonly Field[];
  readonly calendar: CalendarSystem;
  readonly systems: readonly CalendarSystem[];
  readonly onStep: (s: -1 | 1) => void;
  readonly onToday: () => void;
  /** Save a view setting (`mode`, `dateField`, `calendar`). */
  readonly onSet: (key: string, value: unknown) => void;
}

/** The calendar's header: previous / next / today, the heading, the mode switch and (for view editors) the field and calendar-system pickers. */
export function CalendarHead({
  mode,
  heading,
  dateField,
  dateFields,
  calendar,
  systems,
  onStep,
  onToday,
  onSet,
}: CalendarHeadProps): React.JSX.Element {
  const { t, can } = useDatabaseUI();
  const [head, setHead] = useState<HTMLDivElement | null>(null);
  const { width } = useSize(head);
  const modeName = (m: CalendarHeadProps["mode"]): string =>
    t(`database.calendar.mode.${m}` as "database.calendar.mode.month");
  return (
    <div ref={setHead} className="muharrir-db-cal-head">
      <div className="muharrir-db-cal-nav">
        <IconButton
          icon="chevron-left"
          mirror
          label={t("database.calendar.prev")}
          onClick={() => onStep(-1)}
        />
        <IconButton
          icon="chevron-right"
          mirror
          label={t("database.calendar.next")}
          onClick={() => onStep(1)}
        />
        <button type="button" className="muharrir-btn" onClick={onToday}>
          {t("database.calendar.today")}
        </button>
      </div>
      <div className="muharrir-db-cal-title" aria-live="polite">
        {heading}
      </div>
      <div className="muharrir-db-cal-controls">
        {width > 0 && width < NARROW ? (
          <Choice
            look="quiet"
            label={t("database.calendar.title")}
            value={mode}
            options={MODES.map((id) => ({ id, label: modeName(id) }))}
            onChange={(m) => onSet("mode", m)}
          />
        ) : (
          <div
            role="group"
            aria-label={t("database.calendar.title")}
            className="muharrir-db-segment"
          >
            {MODES.map((m) => (
              <button
                key={m}
                type="button"
                className="muharrir-btn"
                aria-pressed={mode === m}
                onClick={() => onSet("mode", m)}
              >
                {modeName(m)}
              </button>
            ))}
          </div>
        )}
        {can("editView") ? (
          <>
            <Choice
              look="quiet"
              className="muharrir-db-cal-pick"
              label={t("database.calendar.dateField")}
              value={dateField.id}
              options={dateFields.map((f) => ({ id: f.id, label: f.name }))}
              onChange={(id) => onSet("dateField", id)}
            />
            <Choice
              look="quiet"
              className="muharrir-db-cal-pick"
              label={t("database.calendar.system")}
              value={calendar}
              options={systems.map((id) => ({
                id,
                label: t(`database.calendar.system.${id}` as "database.calendar.system.gregory"),
              }))}
              onChange={(id) => onSet("calendar", id)}
            />
          </>
        ) : null}
      </div>
    </div>
  );
}
