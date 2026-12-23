import { describe, expect, it } from "vitest";
import {
  computeFormulas,
  evaluateQuery,
  type Field,
  type FilterGroup,
  type Row,
} from "../src/index.ts";
import { windowRange } from "../src/view/window.ts";
import { CTX } from "./fixtures.ts";

const fields: Field[] = [
  { id: "name", name: "Name", type: "text" },
  {
    id: "status",
    name: "Status",
    type: "select",
    options: [
      { id: "a", label: "A", color: "gray" },
      { id: "b", label: "B", color: "blue" },
      { id: "c", label: "C", color: "green" },
    ],
  },
  { id: "n", name: "Qty", type: "number" },
  { id: "d", name: "Due", type: "date" },
  { id: "f", name: "Double", type: "formula", expression: 'prop("Qty") * 2', resultType: "number" },
];
const make = (count: number): Row[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `r${i}`,
    order: i,
    createdAt: 0,
    updatedAt: 0,
    values: {
      name: `Task ${i}`,
      status: ["a", "b", "c"][i % 3] as string,
      n: (i * 7) % 1000,
      d: `2026-0${(i % 9) + 1}-1${i % 9}`,
    },
  }));

/** Budgets are generous (shared CI machines, parallel suites); the point is to catch O(n²) regressions, not 10 % drifts. */
describe("EC-DBX-27 · database performance budgets (100k rows)", () => {
  const rows = make(100_000);
  const filter: FilterGroup = {
    kind: "group",
    mode: "and",
    items: [
      { kind: "condition", field: "status", op: "is", value: "b" },
      { kind: "condition", field: "n", op: "gt", value: 500 },
    ],
  };

  it("filter + sort + group + first page of 100k rows", () => {
    const t = performance.now();
    const page = evaluateQuery(
      rows,
      fields,
      {
        limit: 100,
        filter,
        sort: [
          { field: "n", dir: "desc" },
          { field: "name", dir: "asc" },
        ],
        group: { field: "status" },
      },
      CTX,
    );
    const ms = performance.now() - t;
    expect(page.totalCount).toBeGreaterThan(10_000);
    expect(page.rows).toHaveLength(100);
    expect(ms).toBeLessThan(4000);
  }, 60_000);

  it("text search over 100k rows", () => {
    const t = performance.now();
    const page = evaluateQuery(rows, fields, { limit: 50, search: "task 99999" }, CTX);
    expect(page.totalCount).toBe(1);
    expect(performance.now() - t).toBeLessThan(6000);
  }, 60_000);

  it("20k formula cells", () => {
    const t = performance.now();
    const out = computeFormulas(rows.slice(0, 20_000), fields, CTX);
    expect(out.size).toBe(20_000);
    expect(performance.now() - t).toBeLessThan(2500);
  }, 60_000);

  it("windowing is O(1): 1M rows cost microseconds", () => {
    const t = performance.now();
    for (let i = 0; i < 100_000; i++)
      windowRange({ scrollTop: i * 37, viewport: 600, rowSize: 36, count: 1_000_000 });
    expect(performance.now() - t).toBeLessThan(500);
  });
});
