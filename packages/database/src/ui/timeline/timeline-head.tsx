import type { Field } from "../../model.ts";
import { ZOOMS, type Zoom } from "../../view/timeline-math.ts";
import { Choice, ChoiceField } from "../choice.tsx";
import { useDatabaseUI } from "../context.tsx";
import { ViewOptions } from "../view-options.tsx";

/** Props of {@link TimelineHead}. */
export interface TimelineHeadProps {
  /** Too narrow for a button per zoom level: they become one menu. */
  readonly narrow: boolean;
  readonly zoom: Zoom;
  readonly startField: Field;
  readonly endField: Field | undefined;
  readonly dateFields: readonly Field[];
  /** Save a view setting (`zoom`, `startField`, `endField`). */
  readonly onSet: (key: string, value: unknown) => void;
  readonly onToday: () => void;
}

/** The timeline's header: zoom levels, "today" and (for view editors) which date fields place the bars. */
export function TimelineHead({
  narrow,
  zoom,
  startField,
  endField,
  dateFields,
  onSet,
  onToday,
}: TimelineHeadProps): React.JSX.Element {
  const { t, can } = useDatabaseUI();
  return (
    <div className="muharrir-db-cal-head">
      <button type="button" className="muharrir-btn" onClick={onToday}>
        {t("database.timeline.today")}
      </button>
      {narrow ? (
        <Choice<Zoom>
          look="quiet"
          label={t("database.timeline.zoom")}
          value={zoom}
          options={ZOOMS.map((z) => ({
            id: z,
            label: t(`database.timeline.zoom.${z}` as "database.timeline.zoom.day"),
          }))}
          onChange={(z) => onSet("zoom", z)}
        />
      ) : (
        <div role="group" aria-label={t("database.timeline.zoom")} className="muharrir-db-segment">
          {ZOOMS.map((z) => (
            <button
              key={z}
              type="button"
              className="muharrir-btn"
              aria-pressed={zoom === z}
              onClick={() => onSet("zoom", z)}
            >
              {t(`database.timeline.zoom.${z}` as "database.timeline.zoom.day")}
            </button>
          ))}
        </div>
      )}
      {can("editView") ? (
        <ViewOptions>
          <ChoiceField
            label={t("database.timeline.startField")}
            value={startField.id}
            options={dateFields.map((f) => ({ id: f.id, label: f.name }))}
            onChange={(id) => onSet("startField", id)}
          />
          <ChoiceField
            label={t("database.timeline.endField")}
            value={endField?.id ?? ""}
            options={[
              { id: "", label: t("database.chart.none") },
              ...dateFields.map((f) => ({ id: f.id, label: f.name })),
            ]}
            onChange={(id) => onSet("endField", id)}
          />
        </ViewOptions>
      ) : null}
    </div>
  );
}
