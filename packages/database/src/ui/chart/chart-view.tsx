import { IconButton, Menu } from "@muharrir/react";
import { useMemo, useRef, useState } from "react";
import type { Field } from "../../model.ts";
import { DAY } from "../../view/calendar-math.ts";
import { buildChart, type ChartAgg, type ChartKind, chartConfigOf } from "../../view/chart-math.ts";
import { setConfig } from "../../view/model.ts";
import { Choice, ChoiceField } from "../choice.tsx";
import { useDatabaseUI } from "../context.tsx";
import { useSize } from "../hooks.ts";
import { downloadText } from "../import-export.ts";
import { ViewOptions } from "../view-options.tsx";
import type { ViewProps } from "../view-props.ts";
import { downloadBlob, svgToPng, svgToString } from "./chart-export.ts";
import { ChartSvg, colorOf } from "./chart-svg.tsx";

const KINDS: readonly ChartKind[] = [
  "bar",
  "stacked",
  "line",
  "area",
  "pie",
  "donut",
  "scatter",
  "radar",
];
const AGGS: readonly ChartAgg[] = ["count", "sum", "avg", "min", "max"];
const isNumeric = (f: Field): boolean =>
  f.type === "number" ||
  f.type === "rating" ||
  (f.type === "formula" && f.resultType === "number") ||
  (f.type === "rollup" && f.fn !== "earliest" && f.fn !== "latest");
const isDateField = (f: Field | undefined): boolean =>
  f?.type === "date" || f?.type === "createdAt" || f?.type === "updatedAt";

const named = (f: Field): { readonly id: string; readonly label: string } => ({
  id: f.id,
  label: f.name,
});

/**
 * The chart view: bar, stacked, line, area, pie, donut, scatter and radar drawn as SVG by our own renderer; X is any
 * field (dates bucket by day / week / month / year), Y is a count or a sum / average / min / max of a numeric field,
 * optionally split into series. Accessible by design: the SVG has a summary label, every mark a `<title>`, and a data
 * table is one button away (and what screen readers get). Exports PNG, SVG and CSV.
 */
export function ChartView({ rows }: ViewProps): React.JSX.Element {
  const ui = useDatabaseUI();
  const { view, fields, t, ctx, dir, editView, can } = ui;
  const config = useMemo(() => chartConfigOf(view.config, fields), [view.config, fields]);
  const data = useMemo(() => buildChart(rows, fields, config, ctx), [rows, fields, config, ctx]);
  const [table, setTable] = useState(false);
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const [figure, setFigure] = useState<HTMLElement | null>(null);
  const { width } = useSize(figure);
  // Drawn at the size it is shown at, so its text is as large as the rest of the block's on every width.
  const plot = useMemo(
    () => (width > 0 ? { w: Math.round(width), h: width < 480 ? 260 : 320 } : { w: 640, h: 340 }),
    [width],
  );
  const x = fields.find((f) => f.id === config.x);
  const number = new Intl.NumberFormat(ctx.locale, { maximumFractionDigits: 2 });
  const set = (key: string, value: unknown): void => editView(setConfig(view, key, value));
  const kindLabel = t(`database.chart.kind.${config.kind}` as "database.chart.kind.bar");
  const label = t("database.chart.summary", {
    kind: kindLabel,
    x: x?.name ?? "",
    count: config.kind === "scatter" ? data.points.length : data.categories.length,
  });
  const empty =
    config.kind === "scatter"
      ? data.points.length === 0
      : data.categories.length === 0 || data.series.length === 0;
  const pie = config.kind === "pie" || config.kind === "donut";
  const none = { id: "", label: t("database.chart.none") };
  const noSeries = t("database.chart.noSeries");
  const seriesName = (s: { key: string; label: string }): string =>
    s.key === "\u0000" ? noSeries : s.label;
  const xLabel = (v: number): string =>
    isDateField(x)
      ? new Intl.DateTimeFormat(ctx.locale, { dateStyle: "medium", timeZone: "UTC" }).format(
          Math.round(v) * DAY,
        )
      : number.format(v);

  const exportData = (): string => {
    const header = [x?.name ?? "", ...data.series.map(seriesName)].join(",");
    const lines = data.categories.map((c, i) =>
      [c.label, ...data.series.map((s) => s.values[i] ?? "")]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(","),
    );
    return `﻿${[header, ...lines].join("\r\n")}\r\n`;
  };
  const doExport = (id: string): void => {
    const el = svg.current;
    const doc = el?.ownerDocument ?? document;
    if (id === "csv") downloadText(doc, "chart.csv", exportData());
    else if (id === "svg" && el)
      downloadBlob(doc, "chart.svg", new Blob([svgToString(el)], { type: "image/svg+xml" }));
    else if (id === "png" && el)
      void svgToPng(el, plot.w, plot.h).then((b) => b && downloadBlob(doc, "chart.png", b));
  };

  return (
    <div className="muharrir-db-chart">
      <div className="muharrir-db-cal-head">
        {can("editView") ? (
          <div className="muharrir-db-cal-controls">
            <Choice<ChartKind>
              look="quiet"
              label={t("database.chart.kind")}
              value={config.kind}
              options={KINDS.map((k) => ({
                id: k,
                label: t(`database.chart.kind.${k}` as "database.chart.kind.bar"),
              }))}
              onChange={(k) => set("kind", k)}
            />
            <ViewOptions>
              <ChoiceField
                label={t("database.chart.x")}
                value={config.x}
                options={fields.map(named)}
                onChange={(id) => set("x", id)}
              />
              <ChoiceField
                label={t("database.chart.y")}
                value={config.y ?? ""}
                options={[none, ...fields.filter(isNumeric).map(named)]}
                onChange={(id) => set("y", id)}
              />
              <ChoiceField<ChartAgg>
                label={t("database.chart.agg")}
                value={config.agg}
                options={AGGS.map((a) => ({
                  id: a,
                  label: t(`database.chart.agg.${a}` as "database.chart.agg.count"),
                }))}
                onChange={(id) => set("agg", id)}
              />
              {!pie && config.kind !== "scatter" ? (
                <ChoiceField
                  label={t("database.chart.series")}
                  value={config.series ?? ""}
                  options={[
                    none,
                    ...fields
                      .filter(
                        (f) =>
                          f.id !== config.x &&
                          ["select", "multiSelect", "checkbox", "text"].includes(f.type),
                      )
                      .map(named),
                  ]}
                  onChange={(id) => set("series", id)}
                />
              ) : null}
              {isDateField(x) ? (
                <ChoiceField
                  label={t("database.chart.bucket")}
                  value={config.bucket}
                  options={(["day", "week", "month", "year"] as const).map((b) => ({
                    id: b,
                    label: t(`database.chart.bucket.${b}` as "database.chart.bucket.day"),
                  }))}
                  onChange={(id) => set("bucket", id)}
                />
              ) : null}
            </ViewOptions>
          </div>
        ) : null}
        <div className="muharrir-db-cal-controls">
          <IconButton
            icon={table ? "chart" : "table"}
            label={table ? t("database.chart.showChart") : t("database.chart.showData")}
            onClick={() => setTable((v) => !v)}
          />
          <IconButton
            icon="more"
            label={t("database.more")}
            aria-haspopup="menu"
            onClick={(e) => setMenu(e.currentTarget)}
          />
        </div>
      </div>
      {empty ? (
        <div className="muharrir-db-empty" role="status">
          {x ? t("database.chart.noData") : t("database.chart.chooseField")}
        </div>
      ) : table ? (
        <table className="muharrir-db-datatable">
          <caption>{label}</caption>
          <thead>
            <tr>
              <th scope="col">{x?.name}</th>
              {data.series.map((s) => (
                <th key={s.key} scope="col">
                  {seriesName(s)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.categories.map((c, i) => (
              <tr key={c.key}>
                <th scope="row">{c.label}</th>
                {data.series.map((s) => (
                  <td key={s.key}>{s.values[i] === null ? "" : number.format(s.values[i] ?? 0)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <figure ref={setFigure} className="muharrir-db-figure">
          <ChartSvg
            ref={svg}
            size={plot}
            kind={config.kind}
            data={data}
            dir={dir}
            label={label}
            format={(n) => number.format(n)}
            noSeries={noSeries}
            xLabel={xLabel}
          />
          {config.kind !== "scatter" &&
          (pie ? data.categories.length > 0 : data.series.length > 1) ? (
            <ul className="muharrir-db-legend">
              {(pie ? data.categories : data.series).map((s, i) => (
                <li key={s.key}>
                  <span
                    className="muharrir-db-legend__swatch"
                    style={{ background: `var(--muharrir-${colorOf(i)}-fg)` }}
                    aria-hidden="true"
                  />{" "}
                  {"key" in s && s.key === "\u0000" ? noSeries : s.label}
                </li>
              ))}
            </ul>
          ) : null}
        </figure>
      )}
      {data.skipped > 0 ? (
        <p className="muharrir-db-muted muharrir-db-cal-undated">
          {t("database.chart.skipped", { count: data.skipped })}
        </p>
      ) : null}
      {menu ? (
        <Menu
          open
          anchor={menu}
          dir={dir}
          label={t("database.more")}
          itemRole="menuitem"
          items={[
            { id: "png", label: t("database.chart.exportPng"), disabled: table || empty },
            { id: "svg", label: t("database.chart.exportSvg"), disabled: table || empty },
            { id: "csv", label: t("database.chart.exportCsv"), disabled: empty },
          ]}
          onSelect={(id) => {
            setMenu(null);
            doExport(id);
          }}
          onDismiss={() => setMenu(null)}
        />
      ) : null}
    </div>
  );
}
