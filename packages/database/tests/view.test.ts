import { describe, expect, it } from "vitest";
import { createDatabaseHistory, groupRows, memoryDatabaseAdapter, parseCsv } from "../src/index.ts";
import { neighbourColumn, planBoardMove, reorderWithin } from "../src/view/board.ts";
import { clampCell, nextCell, tabCell } from "../src/view/grid-nav.ts";
import {
  COLUMN,
  cycleSort,
  effectiveView,
  flattenGroups,
  isManualOrder,
  moveVisible,
  queryOf,
  setSummary,
  setWidth,
  toggleVisible,
  widthOf,
} from "../src/view/model.ts";
import { chunk, planPaste, rowsToTsv } from "../src/view/paste.ts";
import { scrollTopFor, windowRange } from "../src/view/window.ts";
import { CTX, FIELDS, makeIds, rows } from "./fixtures.ts";

describe("EC-DBX-15 · virtual window", () => {
  it("renders only what is visible plus overscan, for any scroll position and size", () => {
    const w = windowRange({
      scrollTop: 400,
      viewport: 200,
      rowSize: 40,
      count: 100_000,
      overscan: 4,
    });
    expect(w).toEqual({ start: 6, end: 20, total: 4_000_000 });
    expect(windowRange({ scrollTop: 0, viewport: 200, rowSize: 40, count: 3 })).toMatchObject({
      start: 0,
      end: 3,
    });
    expect(windowRange({ scrollTop: 99_999_999, viewport: 200, rowSize: 40, count: 10 }).end).toBe(
      10,
    );
    expect(windowRange({ scrollTop: 0, viewport: 0, rowSize: 0, count: 0 })).toEqual({
      start: 0,
      end: 0,
      total: 0,
    });
  });
  it("property: the window always contains the visible rows and stays small", () => {
    for (let i = 0; i < 300; i++) {
      const count = 1 + Math.floor(Math.random() * 200_000);
      const rowSize = 20 + Math.floor(Math.random() * 60);
      const viewport = 100 + Math.floor(Math.random() * 1200);
      const scrollTop = Math.floor(Math.random() * count * rowSize);
      const w = windowRange({ scrollTop, viewport, rowSize, count });
      const first = Math.floor(scrollTop / rowSize);
      expect(w.start).toBeLessThanOrEqual(Math.min(first, count - 1));
      expect(w.end).toBeGreaterThan(
        Math.min(count - 1, first + Math.floor(viewport / rowSize)) - 0,
      );
      expect(w.end - w.start).toBeLessThan(viewport / rowSize + 20);
    }
  });
  it("scrollTopFor moves the least needed", () => {
    expect(scrollTopFor(5, { scrollTop: 0, viewport: 200, rowSize: 40 })).toBe(40); // bottom aligned
    expect(scrollTopFor(0, { scrollTop: 100, viewport: 200, rowSize: 40 })).toBe(0);
    expect(scrollTopFor(3, { scrollTop: 100, viewport: 200, rowSize: 40 })).toBe(100);
  });
});

describe("EC-DBX-16 · grid keyboard navigation (RTL aware)", () => {
  const dims = { rows: 5, cols: 4, dir: "ltr" as const, page: 3 };
  it("arrows follow the reading direction and never wrap or leave the grid", () => {
    expect(nextCell({ row: 1, col: 1 }, "ArrowRight", dims)).toEqual({ row: 1, col: 2 });
    expect(nextCell({ row: 1, col: 1 }, "ArrowRight", { ...dims, dir: "rtl" })).toEqual({
      row: 1,
      col: 0,
    });
    expect(nextCell({ row: 1, col: 0 }, "ArrowLeft", dims)).toEqual({ row: 1, col: 0 });
    expect(nextCell({ row: 4, col: 3 }, "ArrowDown", dims)).toEqual({ row: 4, col: 3 });
    expect(nextCell({ row: 0, col: 0 }, "ArrowUp", dims)).toEqual({ row: 0, col: 0 });
  });
  it("home/end/page/ctrl combinations", () => {
    expect(nextCell({ row: 2, col: 2 }, "Home", dims)).toEqual({ row: 2, col: 0 });
    expect(nextCell({ row: 2, col: 2 }, "End", dims, true)).toEqual({ row: 4, col: 3 });
    expect(nextCell({ row: 0, col: 2 }, "PageDown", dims)).toEqual({ row: 3, col: 2 });
    expect(nextCell({ row: 1, col: 2 }, "PageUp", dims)).toEqual({ row: 0, col: 2 });
    expect(nextCell({ row: 0, col: 0 }, "x", dims)).toBeNull();
    expect(nextCell({ row: 0, col: 0 }, "ArrowDown", { ...dims, rows: 0 })).toBeNull();
  });
  it("tab wraps rows and releases focus at the ends; clampCell repairs stale positions", () => {
    expect(tabCell({ row: 0, col: 3 }, dims, false)).toEqual({ row: 1, col: 0 });
    expect(tabCell({ row: 4, col: 3 }, dims, false)).toBeNull();
    expect(tabCell({ row: 0, col: 0 }, dims, true)).toBeNull();
    expect(tabCell({ row: 2, col: 0 }, dims, true)).toEqual({ row: 1, col: 3 });
    expect(clampCell({ row: 9, col: 9 }, dims)).toEqual({ row: 4, col: 3 });
  });
});

describe("EC-DB-01 · paste planning (Sheets TSV)", () => {
  const data = rows([
    { name: "A", n: 1 },
    { name: "B", n: 2 },
  ]);
  it("a single value fills one cell; rows past the end are created; extra columns dropped; computed fields skipped", () => {
    const one = planPaste(FIELDS, data, [["Z"]], 0, 0, CTX);
    expect(one.updates).toEqual([{ rowId: "r1", patch: { name: "Z" } }]);
    const grid = planPaste(
      FIELDS,
      data,
      [
        ["x", "5"],
        ["y", "6"],
        ["w", "7"],
      ],
      1,
      0,
      CTX,
    );
    expect(grid.updates.map((u) => u.rowId)).toEqual(["r2"]);
    expect(grid.creates).toEqual([
      { name: "y", n: 6 },
      { name: "w", n: 7 },
    ]);
    const clipped = planPaste(FIELDS.slice(0, 2), data, [["a", "1", "2", "3"]], 0, 0, CTX);
    expect(Object.keys(clipped.updates[0]?.patch ?? {})).toEqual(["name", "n"]);
  });
  it("unconvertible text leaves the cell alone", () => {
    expect(planPaste(FIELDS, data, [["", "not a number"]], 0, 0, CTX).updates).toEqual([]);
  });
  it("5,000 rows are chunked by 100", () => {
    const big = Array.from({ length: 5000 }, (_, i) => [`r${i}`]);
    const plan = planPaste(FIELDS, [], big, 0, 0, CTX);
    expect(plan.creates).toHaveLength(5000);
    expect(chunk(plan.creates, 100)).toHaveLength(50);
  });
  it("copy: TSV is sanitized and round-trips through the parser", () => {
    const tsv = rowsToTsv(FIELDS.slice(0, 3), rows([{ name: "a\tb\nc", n: 3, s: "a" }]), CTX, true);
    const back = parseCsv(tsv, "\t").rows;
    expect(back[0]).toEqual(["Name", "Qty", "Status"]);
    expect(back[1]).toEqual(["a b c", "3", "Alpha"]);
  });
});

describe("EC-DBX-17 · board moves", () => {
  const data = rows([
    { name: "1", s: "a" },
    { name: "2", s: "a" },
    { name: "3", s: "b" },
    { name: "4" },
  ]);
  const field = FIELDS[2] as (typeof FIELDS)[number];
  const columns = groupRows(data, FIELDS, { field: "s" }, CTX);
  const row = (id: string) => data.find((r) => r.id === id) as (typeof data)[number];
  it("cross-column move rewrites the value and positions before the card at the index", () => {
    const plan = planBoardMove({
      row: row("r1"),
      field,
      from: "a",
      to: "b",
      index: 0,
      columns,
      manual: true,
      ctx: CTX,
    });
    expect(plan.patch).toEqual({ s: "b" });
    expect(plan.at).toEqual({ before: "r3" });
  });
  it("dropping at the end appends after the last card; dropping on the empty column clears the value", () => {
    expect(
      planBoardMove({
        row: row("r1"),
        field,
        from: "a",
        to: "b",
        index: 5,
        columns,
        manual: true,
        ctx: CTX,
      }).at,
    ).toEqual({ after: "r3" });
    expect(
      planBoardMove({
        row: row("r1"),
        field,
        from: "a",
        to: null,
        index: 0,
        columns,
        manual: true,
        ctx: CTX,
      }).patch,
    ).toEqual({ s: null });
  });
  it("same column: reorder only; dropping where it already is is a no-op", () => {
    expect(
      planBoardMove({
        row: row("r1"),
        field,
        from: "a",
        to: "a",
        index: 2,
        columns,
        manual: true,
        ctx: CTX,
      }),
    ).toMatchObject({ patch: null, at: { after: "r2" } });
    expect(
      planBoardMove({
        row: row("r1"),
        field,
        from: "a",
        to: "a",
        index: 0,
        columns,
        manual: true,
        ctx: CTX,
      }).noop,
    ).toBe(true);
    expect(
      planBoardMove({
        row: row("r1"),
        field,
        from: "a",
        to: "a",
        index: 1,
        columns,
        manual: true,
        ctx: CTX,
      }).noop,
    ).toBe(true);
  });
  it("with a sort active the position is not changed", () => {
    expect(
      planBoardMove({
        row: row("r1"),
        field,
        from: "a",
        to: "b",
        index: 0,
        columns,
        manual: false,
        ctx: CTX,
      }).at,
    ).toBeNull();
  });
  it("multi-select swaps the source option for the target; checkbox maps to true/false", () => {
    const multi = FIELDS[3] as (typeof FIELDS)[number];
    const d = rows([{ m: ["x", "y"] }]);
    const cols = groupRows(d, FIELDS, { field: "m" }, CTX);
    const plan = planBoardMove({
      row: d[0] as (typeof d)[number],
      field: multi,
      from: "x",
      to: "y",
      index: 0,
      columns: cols,
      manual: false,
      ctx: CTX,
    });
    expect(plan.patch).toEqual({ m: ["y"] });
    const box = FIELDS[5] as (typeof FIELDS)[number];
    expect(
      planBoardMove({
        row: row("r1"),
        field: box,
        from: "false",
        to: "true",
        index: 0,
        columns: [
          { key: "true", rows: [] },
          { key: "false", rows: [row("r1")] },
        ],
        manual: false,
        ctx: CTX,
      }).patch,
    ).toEqual({ c: true });
  });
  it("keyboard alternatives: neighbor column and in-column reorder", () => {
    expect(neighbourColumn(columns, "a", 1)).toBe("b");
    expect(neighbourColumn(columns, "a", -1)).toBeUndefined();
    expect(reorderWithin(data.slice(0, 2), "r1", 1)).toEqual({ after: "r2" });
    expect(reorderWithin(data.slice(0, 2), "r1", -1)).toBeNull();
  });
});

describe("EC-DBX-18 · view edits are pure", () => {
  const view = { id: "v", name: "V", type: "table" as const, visibleFields: ["name", "n"] };
  it("sort cycles asc → desc → none", () => {
    const a = cycleSort(view, "n");
    expect(a.sort).toEqual([{ field: "n", dir: "asc" }]);
    expect(cycleSort(a, "n").sort).toEqual([{ field: "n", dir: "desc" }]);
    expect(cycleSort(cycleSort(a, "n"), "n").sort).toBeUndefined();
  });
  it("visible fields keep field order and never go empty", () => {
    expect(toggleVisible(view, FIELDS, "s", true).visibleFields).toEqual(["name", "n", "s"]);
    expect(
      toggleVisible({ ...view, visibleFields: ["name"] }, FIELDS, "name", false).visibleFields,
    ).toEqual(["name"]);
    expect(moveVisible(view, "n", 0).visibleFields).toEqual(["n", "name"]);
  });
  it("widths clamp; summaries set and clear", () => {
    expect(widthOf(setWidth(view, "n", 5), "n")).toBe(COLUMN.min);
    expect(widthOf(setWidth(view, "n", 99999), "n")).toBe(COLUMN.max);
    expect(setSummary(setSummary(view, "n", "sum"), "n", null).summary).toBeUndefined();
  });
  it("overlay filters AND onto the saved filter; manual order only without a sort", () => {
    const saved = {
      ...view,
      filter: {
        kind: "group" as const,
        mode: "and" as const,
        items: [{ kind: "condition" as const, field: "n", op: "gt" as const, value: 1 }],
      },
    };
    const over = {
      filter: {
        kind: "group" as const,
        mode: "and" as const,
        items: [{ kind: "condition" as const, field: "name", op: "contains" as const, value: "x" }],
      },
    };
    expect(effectiveView(saved, over).filter?.items).toHaveLength(2);
    expect(queryOf(saved, { ...over, search: "  hi " }, 50).search).toBe("hi");
    expect(isManualOrder(view)).toBe(true);
    expect(isManualOrder(view, { sort: [{ field: "n", dir: "asc" }] })).toBe(false);
  });
  it("collapsed groups keep only their header", () => {
    const g = groupRows(rows([{ s: "a" }, { s: "b" }]), FIELDS, { field: "s" }, CTX);
    expect(flattenGroups(g, new Set(["a"])).map((i) => i.kind)).toEqual(["group", "group", "row"]);
  });
});

describe("EC-DBX-10 · history batch", () => {
  it("a batch is one undo step and undoes in reverse order", async () => {
    const adapter = memoryDatabaseAdapter({ ids: makeIds(), clock: () => 1 });
    const db = (await adapter.createDatabase?.({ name: "x", template: "tasks" })) as string;
    const h = createDatabaseHistory(adapter, db);
    const page = () => adapter.snapshot(db)?.rows ?? [];
    const [a, b] = page();
    if (!a || !b) throw new Error("fixture");
    await h.batch(async () => {
      await h.updateRow(a, { name: "Moved" });
      await h.moveRow(a, { after: b.id }, { before: b.id });
    });
    expect(page()[1]?.values["name"]).toBe("Moved");
    await h.undo();
    expect(page()[0]?.values["name"]).toBe(a.values["name"]);
    expect(h.canUndo.getSnapshot()).toBe(false);
    await h.redo();
    expect(page()[1]?.values["name"]).toBe("Moved");
  });
});
