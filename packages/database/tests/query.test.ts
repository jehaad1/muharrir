import { describe, expect, it } from "vitest";
import { computeFormulas } from "../src/formula/index.ts";
import {
  aggregate,
  evaluateQuery,
  type FilterGroup,
  filterRows,
  foldText,
  groupRows,
  matchesFilter,
  operatorsFor,
  orderBetween,
  relativeWindow,
  sortRows,
  templateData,
} from "../src/index.ts";
import { cellOf, dateText, isFormulaError } from "../src/values.ts";
import { CTX, FIELDS, makeIds, NOW, rows, tasks } from "./fixtures.ts";

const data = rows([
  { name: "Café", n: 3, s: "a", m: ["x"], d: "2026-03-09", c: true },
  { name: "cafe latte", n: 10, s: "b", m: ["x", "y"], d: "2026-03-12" },
  { name: "كتاب", n: 7, s: "a", d: "2026-03-20T10:00:00Z", c: false },
  { name: "", s: "b", m: [] },
  { name: "Zed", n: -2 },
]);
const fmap = new Map(FIELDS.map((f) => [f.id, f]));
const and = (...items: FilterGroup["items"][number][]): FilterGroup => ({
  kind: "group",
  mode: "and",
  items,
});
const ids = (rs: readonly { id: string }[]): string[] => rs.map((r) => r.id);

describe("EC-DBX-01 · filters per field type", () => {
  it("text contains is case/diacritics-insensitive", () => {
    const f = and({ kind: "condition", field: "name", op: "contains", value: "CAFE" });
    expect(ids(filterRows(data, FIELDS, { filter: f }, CTX))).toEqual(["r1", "r2"]);
  });
  it("Arabic letter forms fold in search", () => {
    expect(ids(filterRows(data, FIELDS, { search: "كتاب" }, CTX))).toEqual(["r3"]);
    expect(ids(filterRows(data, FIELDS, { search: "ZED" }, CTX))).toEqual(["r5"]);
  });
  it("numbers compare numerically and empties never match gt/lt", () => {
    const gt = and({ kind: "condition", field: "n", op: "gt", value: 2 });
    expect(ids(filterRows(data, FIELDS, { filter: gt }, CTX))).toEqual(["r1", "r2", "r3"]);
    const lt = and({ kind: "condition", field: "n", op: "lt", value: 5 });
    expect(ids(filterRows(data, FIELDS, { filter: lt }, CTX))).toEqual(["r1", "r5"]);
  });
  it("select / multiSelect set operators", () => {
    expect(
      ids(
        filterRows(
          data,
          FIELDS,
          { filter: and({ kind: "condition", field: "s", op: "is", value: "a" }) },
          CTX,
        ),
      ),
    ).toEqual(["r1", "r3"]);
    expect(
      ids(
        filterRows(
          data,
          FIELDS,
          { filter: and({ kind: "condition", field: "m", op: "hasAll", value: ["x", "y"] }) },
          CTX,
        ),
      ),
    ).toEqual(["r2"]);
    expect(
      ids(
        filterRows(
          data,
          FIELDS,
          { filter: and({ kind: "condition", field: "m", op: "hasNone", value: ["x"] }) },
          CTX,
        ),
      ),
    ).toEqual(["r3", "r4", "r5"]);
  });
  it("checkbox, empty and nested OR groups", () => {
    expect(
      ids(
        filterRows(
          data,
          FIELDS,
          { filter: and({ kind: "condition", field: "c", op: "checked" }) },
          CTX,
        ),
      ),
    ).toEqual(["r1"]);
    expect(
      ids(
        filterRows(
          data,
          FIELDS,
          { filter: and({ kind: "condition", field: "n", op: "isEmpty" }) },
          CTX,
        ),
      ),
    ).toEqual(["r4"]);
    const either = and({
      kind: "group",
      mode: "or",
      items: [
        { kind: "condition", field: "name", op: "is", value: "zed" },
        { kind: "condition", field: "s", op: "is", value: "b" },
      ],
    });
    expect(ids(filterRows(data, FIELDS, { filter: either }, CTX))).toEqual(["r2", "r4", "r5"]);
  });
  it("a condition without a value yet filters nothing (a freshly added filter row)", () => {
    for (const value of ["", undefined, null, []]) {
      const f = and({ kind: "condition", field: "name", op: "contains", value });
      expect(filterRows(data, FIELDS, { filter: f }, CTX)).toHaveLength(data.length);
    }
    const zero = and({ kind: "condition", field: "n", op: "eq", value: 0 });
    expect(filterRows(data, FIELDS, { filter: zero }, CTX)).toHaveLength(0); // 0 is a real value
  });
  it("a condition on a removed field is ignored, not 'match nothing'", () => {
    const f = and({ kind: "condition", field: "gone", op: "is", value: "q" });
    expect(data.every((r) => matchesFilter(r, f, fmap, CTX))).toBe(true);
  });
  it("operators are offered per type", () => {
    expect(operatorsFor(FIELDS[1] as (typeof FIELDS)[number])).toContain("gte");
    expect(operatorsFor(FIELDS[5] as (typeof FIELDS)[number])).toEqual(["checked", "unchecked"]);
  });
});

describe("EC-DBX-02 · date filters (relative, ranges, date-only vs time)", () => {
  it("is / before / after use calendar days", () => {
    expect(
      ids(
        filterRows(
          data,
          FIELDS,
          { filter: and({ kind: "condition", field: "d", op: "is", value: "2026-03-20" }) },
          CTX,
        ),
      ),
    ).toEqual(["r3"]);
    expect(
      ids(
        filterRows(
          data,
          FIELDS,
          { filter: and({ kind: "condition", field: "d", op: "before", value: "2026-03-10" }) },
          CTX,
        ),
      ),
    ).toEqual(["r1"]);
    expect(
      ids(
        filterRows(
          data,
          FIELDS,
          { filter: and({ kind: "condition", field: "d", op: "after", value: "2026-03-10" }) },
          CTX,
        ),
      ),
    ).toEqual(["r2", "r3"]);
  });
  it("within is relative to the injected now", () => {
    const next7 = and({
      kind: "condition",
      field: "d",
      op: "within",
      value: { dir: "next", n: 7, unit: "day" },
    });
    expect(ids(filterRows(data, FIELDS, { filter: next7 }, CTX))).toEqual(["r2"]);
    const past2 = and({
      kind: "condition",
      field: "d",
      op: "within",
      value: { dir: "past", n: 2, unit: "day" },
    });
    expect(ids(filterRows(data, FIELDS, { filter: past2 }, CTX))).toEqual(["r1"]);
    expect(relativeWindow({ dir: "past", n: 1, unit: "month" }, NOW)[0]).toBe(
      Date.parse("2026-02-10T00:00:00Z"),
    );
  });
  it("a range overlaps the window", () => {
    const f = [...FIELDS];
    const span = rows([{ d: { start: "2026-03-01", end: "2026-03-15" } }]);
    const next = and({
      kind: "condition",
      field: "d",
      op: "within",
      value: { dir: "next", n: 1, unit: "day" },
    });
    expect(filterRows(span, f, { filter: next }, CTX)).toHaveLength(1);
  });
});

describe("EC-DBX-03 · sorting and grouping", () => {
  it("empties sort last in both directions; text is numeric-aware", () => {
    expect(ids(sortRows(data, FIELDS, [{ field: "n", dir: "asc" }], CTX))).toEqual([
      "r5",
      "r1",
      "r3",
      "r2",
      "r4",
    ]);
    expect(ids(sortRows(data, FIELDS, [{ field: "n", dir: "desc" }], CTX))).toEqual([
      "r2",
      "r3",
      "r1",
      "r5",
      "r4",
    ]);
    const named = rows([{ name: "item 10" }, { name: "item 2" }, { name: "Item 1" }]);
    expect(ids(sortRows(named, FIELDS, [{ field: "name", dir: "asc" }], CTX))).toEqual([
      "r3",
      "r2",
      "r1",
    ]);
  });
  it("the sort is stable: ties keep manual order", () => {
    expect(ids(sortRows(data, FIELDS, [{ field: "s", dir: "asc" }], CTX))).toEqual([
      "r1",
      "r3",
      "r2",
      "r4",
      "r5",
    ]);
  });
  it("select groups list every option in option order, multiSelect duplicates, empty group last and only when used", () => {
    const g = groupRows(data, FIELDS, { field: "s" }, CTX);
    expect(g.map((x) => [x.key, ids(x.rows)])).toEqual([
      ["a", ["r1", "r3"]],
      ["b", ["r2", "r4"]],
      [null, ["r5"]],
    ]);
    const multi = groupRows(data, FIELDS, { field: "m" }, CTX);
    expect(multi.map((x) => [x.key, ids(x.rows)])).toEqual([
      ["x", ["r1", "r2"]],
      ["y", ["r2"]],
      [null, ["r3", "r4", "r5"]],
    ]);
    expect(
      groupRows(data, FIELDS, { field: "s", hideEmpty: true, order: ["b"] }, CTX).map((x) => x.key),
    ).toEqual(["b", "a", null]);
  });
  it("evaluateQuery pages with a cursor and reports totals and groups", () => {
    const first = evaluateQuery(
      data,
      FIELDS,
      { limit: 2, sort: [{ field: "n", dir: "asc" }], group: { field: "s" } },
      CTX,
    );
    expect(first.totalCount).toBe(5);
    expect(first.rows).toHaveLength(2);
    expect(first.groups?.map((g) => g.count)).toEqual([2, 2, 1]);
    const second = evaluateQuery(
      data,
      FIELDS,
      { limit: 2, cursor: first.nextCursor as string, group: { field: "s" } },
      CTX,
    );
    expect(second.rows).toHaveLength(2);
    const last = evaluateQuery(data, FIELDS, { limit: 2, cursor: "4" }, CTX);
    expect(last.nextCursor).toBeNull();
  });
});

describe("EC-DBX-04 · ASCII fast path of foldText equals the full fold", () => {
  it("every printable ASCII pair agrees with core fold", async () => {
    const { fold } = await import("@muharrir/core");
    const all = Array.from({ length: 128 }, (_, i) => String.fromCharCode(i)).join("");
    const full = fold(all, {
      caseSensitive: false,
      ignoreDiacritics: true,
      arabicFolding: "standard",
      locale: "en",
    }).norm;
    expect(foldText(all, "en")).toBe(full);
  });
});

describe("EC-DBX-04 · aggregates and order keys", () => {
  const f = (id: string): (typeof FIELDS)[number] =>
    FIELDS.find((x) => x.id === id) as (typeof FIELDS)[number];
  it("numeric summaries ignore empties; empty input is null, never NaN", () => {
    expect(aggregate("sum", f("n"), data, CTX)).toBe(18);
    expect(aggregate("avg", f("n"), data, CTX)).toBe(4.5);
    expect(aggregate("median", f("n"), data, CTX)).toBe(5);
    expect(aggregate("min", f("n"), data, CTX)).toBe(-2);
    expect(aggregate("max", f("n"), [], CTX)).toBeNull();
    expect(aggregate("percentFilled", f("n"), [], CTX)).toBeNull();
  });
  it("counts, percents and dates", () => {
    expect(aggregate("countEmpty", f("n"), data, CTX)).toBe(1);
    expect(aggregate("percentFilled", f("n"), data, CTX)).toBe(0.8);
    expect(aggregate("percentChecked", f("c"), data, CTX)).toBe(0.2);
    expect(aggregate("earliest", f("d"), data, CTX)).toBe("2026-03-09");
    expect(aggregate("latest", f("d"), data, CTX)).toBe("2026-03-20");
  });
  it("orderBetween is strictly between neighbors", () => {
    expect(orderBetween(undefined, undefined)).toBe(1024);
    expect(orderBetween(1, 2)).toBe(1.5);
    expect(orderBetween(undefined, 10)).toBeLessThan(10);
    expect(orderBetween(10, undefined)).toBeGreaterThan(10);
  });
});

describe("EC-DBX-05 · templates are self-consistent", () => {
  it("tasks template: every view only references existing fields; formula computes", () => {
    const { schema, rows: rs } = tasks();
    const ids = new Set(schema.fields.map((f) => f.id));
    for (const v of schema.views) {
      for (const id of v.visibleFields) expect(ids.has(id)).toBe(true);
      if (v.group) expect(ids.has(v.group.field)).toBe(true);
    }
    expect(rs.length).toBeGreaterThan(3);
  });
  it.each(["en", "ar"])(
    "the sample's formula never fails, also for a task without a date (%s)",
    (locale) => {
      const { schema, rows: rs } = templateData("tasks", { now: NOW, ids: makeIds(), locale });
      const formulas = schema.fields.filter((f) => f.type === "formula");
      expect(formulas.length).toBeGreaterThan(0);
      const ctx = { ...CTX, computed: computeFormulas(rs, schema.fields, CTX) };
      for (const f of formulas)
        for (const r of rs) expect(isFormulaError(cellOf(r, f, ctx))).toBe(false);
    },
  );
});

describe("dates in Arabic name the month, with Western digits", () => {
  it("dateText", () => {
    expect(dateText("2026-03-06", "ar", false)).toBe("6 مارس 2026");
    expect(dateText({ start: "2026-03-06", end: "2026-03-09" }, "ar", false)).toBe(
      "6 مارس 2026 – 9 مارس 2026",
    );
  });
});
