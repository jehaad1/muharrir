import { describe, expect, it } from "vitest";
import { DAY } from "../src/view/calendar-math.ts";
import {
  arcPath,
  areaPath,
  buildChart,
  chartConfigOf,
  linePath,
  niceScale,
  radarPoints,
} from "../src/view/chart-math.ts";
import {
  barGeometry,
  daysMoved,
  domainOf,
  msAt,
  PX_PER_DAY,
  periodsFor,
  planBarEdit,
  spanLabel,
  ticksFor,
  xOf,
} from "../src/view/timeline-math.ts";
import { CTX, FIELDS, rows } from "./fixtures.ts";

const d = (iso: string): number => Date.parse(`${iso}T00:00:00Z`);
const data = rows([
  { name: "a", n: 10, s: "a", m: ["x"], d: "2026-01-05" },
  { name: "b", n: 20, s: "a", m: ["x", "y"], d: "2026-01-20" },
  { name: "c", n: 5, s: "b", d: "2026-02-03" },
  { name: "d", n: 7 },
  { name: "e", s: "b", d: "2026-02-04" },
]);

describe("EC-DBX-22 · chart data", () => {
  it("count by select lists every option in order, including empty ones; rows without an X are skipped, not a phantom bar", () => {
    const c = buildChart(data, FIELDS, { kind: "bar", x: "s", agg: "count", bucket: "month" }, CTX);
    expect(c.categories.map((x) => x.label)).toEqual(["Alpha", "Beta"]);
    expect(c.series[0]?.values).toEqual([2, 2]);
    expect(c.skipped).toBe(1);
    const only = buildChart(
      rows([{ s: "b" }]),
      FIELDS,
      { kind: "bar", x: "s", agg: "count", bucket: "month" },
      CTX,
    );
    expect(only.series[0]?.values).toEqual([0, 1]); // "Alpha" stays as an empty bar
  });
  it("sum / avg / min / max of a numeric field per category; empty cells are null, not 0", () => {
    const base = { kind: "bar", x: "s", y: "n", bucket: "month" } as const;
    expect(buildChart(data, FIELDS, { ...base, agg: "sum" }, CTX).series[0]?.values).toEqual([
      30, 5,
    ]);
    expect(buildChart(data, FIELDS, { ...base, agg: "avg" }, CTX).series[0]?.values).toEqual([
      15, 5,
    ]);
    expect(buildChart(data, FIELDS, { ...base, agg: "max" }, CTX).series[0]?.values).toEqual([
      20, 5,
    ]);
    expect(buildChart(data, FIELDS, { ...base, agg: "min" }, CTX).series[0]?.values).toEqual([
      10, 5,
    ]);
    const empty = buildChart(rows([{ s: "a" }]), FIELDS, { ...base, agg: "sum" }, CTX);
    expect(empty.series[0]?.values).toEqual([null, null]);
  });
  it("dates bucket by day / week / month / year and sort chronologically", () => {
    const m = buildChart(
      data,
      FIELDS,
      { kind: "line", x: "d", agg: "count", bucket: "month" },
      CTX,
    );
    expect(m.categories.map((c) => c.key)).toEqual(["2026-01", "2026-02"]);
    expect(m.series[0]?.values).toEqual([2, 2]);
    expect(
      buildChart(data, FIELDS, { kind: "line", x: "d", agg: "count", bucket: "year" }, CTX)
        .categories,
    ).toHaveLength(1);
    expect(
      buildChart(data, FIELDS, { kind: "line", x: "d", agg: "count", bucket: "day" }, CTX)
        .categories,
    ).toHaveLength(4);
    expect(
      buildChart(data, FIELDS, { kind: "line", x: "d", agg: "count", bucket: "week" }, CTX)
        .categories.length,
    ).toBeGreaterThanOrEqual(3);
  });
  it("series split by another field; multi-select rows count in each option", () => {
    const c = buildChart(
      data,
      FIELDS,
      { kind: "stacked", x: "s", series: "m", agg: "count", bucket: "month" },
      CTX,
    );
    expect(c.series.map((s) => s.label).sort()).toEqual(["X", "Y", "—"]); // rows without a tag form their own "none" series
    expect(c.series.find((s) => s.label === "—")?.key).toBe("\u0000");
    const multi = buildChart(
      data,
      FIELDS,
      { kind: "bar", x: "m", agg: "count", bucket: "month" },
      CTX,
    );
    expect(multi.series[0]?.values).toEqual([2, 1]);
  });
  it("scatter needs numeric X and Y", () => {
    const sc = buildChart(
      data,
      FIELDS,
      { kind: "scatter", x: "d", y: "n", agg: "sum", bucket: "day" },
      CTX,
    );
    expect(sc.points).toHaveLength(3);
    expect(sc.skipped).toBe(2);
  });
  it("config falls back safely for unknown values and removed fields", () => {
    expect(chartConfigOf({ kind: "nope", x: "gone", agg: 5 }, FIELDS)).toMatchObject({
      kind: "bar",
      agg: "count",
      x: "s",
      bucket: "month",
    });
    expect(chartConfigOf({ kind: "pie", x: "d", y: "n", series: "zzz" }, FIELDS)).toMatchObject({
      kind: "pie",
      x: "d",
      y: "n",
    });
    expect(
      buildChart(data, [], { kind: "bar", x: "", agg: "count", bucket: "day" }, CTX),
    ).toMatchObject({ categories: [], series: [] });
  });
  it("nice scales include zero, have round steps and cover the data", () => {
    for (let i = 0; i < 200; i++) {
      const max = Math.random() * 10 ** Math.floor(Math.random() * 7);
      const s = niceScale(0, max);
      expect(s.min).toBeLessThanOrEqual(0);
      expect(s.max).toBeGreaterThanOrEqual(max);
      expect(s.ticks.length).toBeGreaterThanOrEqual(2);
      expect(s.ticks.length).toBeLessThanOrEqual(12);
    }
    expect(niceScale(0, 0).max).toBeGreaterThan(0);
    expect(niceScale(-5, 5).min).toBeLessThanOrEqual(-5);
  });
  it("paths: line, area, arcs (full circle does not collapse), radar", () => {
    expect(
      linePath([
        { x: 0, y: 1 },
        { x: 2, y: 3 },
      ]),
    ).toBe("M0.00 1.00 L2.00 3.00");
    expect(
      areaPath(
        [
          { x: 0, y: 1 },
          { x: 2, y: 3 },
        ],
        9,
      ),
    ).toMatch(/Z$/);
    expect(areaPath([], 9)).toBe("");
    expect(arcPath(50, 50, 40, 0, 0, Math.PI * 2)).toMatch(/A40 40 0 1 1/);
    expect(arcPath(50, 50, 40, 20, 0, Math.PI / 2)).toMatch(/A20 20 0 0 0/);
    const pts = radarPoints([1, 1, 1, 1], 50, 50, 40, 1);
    expect(pts[0]).toEqual({ x: 50, y: 10 });
  });
});

describe("EC-DBX-23 · timeline math", () => {
  const scale = { origin: d("2026-03-01"), pxPerDay: 10 };
  it("x ↔ day mapping round-trips; bars never vanish", () => {
    expect(xOf(scale, d("2026-03-11"))).toBe(100);
    expect(msAt(scale, 104)).toBe(d("2026-03-11"));
    expect(barGeometry(scale, { start: d("2026-03-11"), end: d("2026-03-11") })).toEqual({
      x: 100,
      width: 10,
    });
    expect(
      barGeometry({ ...scale, pxPerDay: 0.5 }, { start: d("2026-03-11"), end: d("2026-03-11") })
        .width,
    ).toBe(6);
  });
  it("the domain covers all spans and today with padding", () => {
    const dom = domainOf([{ start: d("2026-03-10"), end: d("2026-03-12") }], d("2026-03-20"), 7);
    expect(dom.from).toBe(d("2026-03-03"));
    expect(dom.to).toBe(d("2026-03-27"));
    expect(domainOf([], d("2026-03-20"), 0)).toEqual({
      from: d("2026-03-20"),
      to: d("2026-03-20"),
    });
  });
  it("ticks per zoom: days, Mondays, month starts, quarters, years", () => {
    const from = d("2026-01-01");
    const to = d("2027-01-31");
    expect(ticksFor("day", from, from + 9 * DAY, "en")).toHaveLength(10);
    expect(
      ticksFor("week", from, d("2026-01-31"), "en").every(
        (t) => new Date(t.ms).getUTCDay() === 1 || new Date(t.ms).getUTCDate() === 1,
      ),
    ).toBe(true);
    expect(ticksFor("month", from, to, "en").filter((t) => t.major)).toHaveLength(2);
    expect(ticksFor("quarter", from, to, "en").map((t) => t.label.slice(0, 2))).toEqual([
      "Q1",
      "Q2",
      "Q3",
      "Q4",
      "Q1",
    ]);
    expect(ticksFor("year", from, to, "en").map((t) => t.label)).toEqual(["2026", "2027"]);
    expect(ticksFor("month", from, to, "ar")[1]?.label).toBeTruthy();
  });
  it("the row above names the month (day, year), from the first day shown to the last, without gaps", () => {
    const from = d("2026-02-23");
    const to = d("2026-05-01");
    const periods = periodsFor("week", from, to, "en");
    expect(periods).toEqual([
      { from, to: d("2026-03-01"), label: "Feb 2026" },
      { from: d("2026-03-01"), to: d("2026-04-01"), label: "Mar 2026" },
      { from: d("2026-04-01"), to, label: "Apr 2026" },
    ]);
    expect(periodsFor("day", from, to, "en")).toEqual(periods);
    expect(periodsFor("hour", from, from + 2 * DAY, "en").map((p) => p.label)).toEqual([
      "Feb 23",
      "Feb 24",
    ]);
    expect(periodsFor("month", from, d("2027-02-01"), "en").map((p) => p.label)).toEqual([
      "2026",
      "2027",
    ]);
    expect(periodsFor("quarter", from, to, "en")).toEqual([]);
    expect(periodsFor("year", from, to, "en")).toEqual([]);
  });
  it("drag distance → whole days, mirrored in RTL; labels", () => {
    expect(daysMoved(25, scale, "ltr")).toBe(3);
    expect(daysMoved(25, scale, "rtl")).toBe(-3);
    expect(daysMoved(4, scale, "ltr")).toBe(0);
    expect(spanLabel({ start: d("2026-03-01"), end: d("2026-03-05") }, "en")).toContain("→");
    expect(Object.keys(PX_PER_DAY)).toHaveLength(6);
  });
});

describe("EC-DBX-24 · timeline bar edits", () => {
  const base = { startField: "s", endField: "e", start: "2026-03-01", end: "2026-03-03" } as const;
  it("separate fields: move shifts both; resizing one edge never crosses the other", () => {
    expect(planBarEdit({ ...base, kind: "move", days: 2 })).toEqual({
      s: "2026-03-03",
      e: "2026-03-05",
    });
    expect(planBarEdit({ ...base, kind: "end", days: 2 })).toEqual({ e: "2026-03-05" });
    expect(planBarEdit({ ...base, kind: "end", days: -9 })).toEqual({ e: "2026-03-01" });
    expect(planBarEdit({ ...base, kind: "start", days: -2 })).toEqual({ s: "2026-02-27" });
    expect(planBarEdit({ ...base, kind: "start", days: 9 })).toEqual({ s: "2026-03-03" });
  });
  it("one range field: move shifts the range, edges resize it", () => {
    const one = { startField: "r", endField: null, end: null } as const;
    expect(
      planBarEdit({
        ...one,
        kind: "move",
        days: 1,
        start: { start: "2026-03-01", end: "2026-03-03" },
      }),
    ).toEqual({ r: { start: "2026-03-02", end: "2026-03-04" } });
    expect(
      planBarEdit({
        ...one,
        kind: "end",
        days: 2,
        start: { start: "2026-03-01", end: "2026-03-03" },
      }),
    ).toEqual({ r: { start: "2026-03-01", end: "2026-03-05" } });
    expect(planBarEdit({ ...one, kind: "end", days: 2, start: "2026-03-01" })).toEqual({
      r: { start: "2026-03-01", end: "2026-03-03" },
    });
  });
});
