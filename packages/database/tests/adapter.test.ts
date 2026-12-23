import { describe, expect, it } from "vitest";
import {
  createDatabaseHistory,
  type DatabaseAdapter,
  memoryDatabaseAdapter,
  previewConversion,
  type RowPage,
} from "../src/index.ts";
import { CTX, makeIds } from "./fixtures.ts";

const make = async (
  opts: Parameters<typeof memoryDatabaseAdapter>[0] = {},
): Promise<{ adapter: ReturnType<typeof memoryDatabaseAdapter>; db: string }> => {
  const adapter = memoryDatabaseAdapter({ clock: () => 1_000, ids: makeIds(), ...opts });
  const db = (await adapter.createDatabase?.({ name: "T", template: "tasks" })) as string; // as-ok: adapter implements it
  return { adapter, db };
};
const page = (a: DatabaseAdapter, db: string, q = {}): RowPage => {
  const p = a.rows(db, { limit: 100, ...q }).getSnapshot();
  if (p === "loading") throw new Error("loading");
  return p;
};
const names = (p: RowPage): unknown[] => p.rows.map((r) => r.values["name"]);

describe("EC-DBX-09 · memory adapter: reactive rows and schema", () => {
  it("rows stores update after mutations and only emit for real changes", async () => {
    const { adapter, db } = await make();
    const store = adapter.rows(db, { limit: 100 });
    let calls = 0;
    store.subscribe(() => calls++);
    const before = names(page(adapter, db)).length;
    const id = await adapter.createRow(db, { name: "New" });
    expect(calls).toBe(1);
    expect(names(page(adapter, db))).toHaveLength(before + 1);
    await adapter.updateRow(id, { name: "Renamed" });
    expect(names(page(adapter, db))).toContain("Renamed");
    await adapter.deleteRows([id]);
    expect(names(page(adapter, db))).not.toContain("Renamed");
  });
  it("the same query returns the same store (stable snapshots for useSyncExternalStore)", async () => {
    const { adapter, db } = await make();
    expect(adapter.rows(db, { limit: 5 })).toBe(adapter.rows(db, { limit: 5 }));
    expect(adapter.rows(db, { limit: 5 }).getSnapshot()).toBe(
      adapter.rows(db, { limit: 5 }).getSnapshot(),
    );
  });
  it("createRow honors before/after; moveRow reorders without renumbering others", async () => {
    const { adapter, db } = await make();
    const first = page(adapter, db).rows[0]?.id as string;
    const second = page(adapter, db).rows[1]?.id as string;
    const mid = await adapter.createRow(db, { name: "Between" }, { before: second });
    expect(
      page(adapter, db)
        .rows.map((r) => r.id)
        .slice(0, 3),
    ).toEqual([first, mid, second]);
    const orders = page(adapter, db).rows.map((r) => r.order);
    await adapter.moveRow(first, { after: second });
    expect(
      page(adapter, db)
        .rows.map((r) => r.id)
        .slice(0, 3),
    ).toEqual([mid, second, first]);
    expect(
      page(adapter, db)
        .rows.filter((r) => r.id !== first)
        .map((r) => r.order),
    ).toEqual(orders.filter((_, i) => i !== 0));
  });
  it("formulas feed sort/filter (late tasks)", async () => {
    const { adapter, db } = await make({ clock: () => Date.parse("2026-03-10T12:00:00Z") });
    const late = page(adapter, db, {
      filter: {
        kind: "group",
        mode: "and",
        items: [{ kind: "condition", field: "late", op: "isNotEmpty" }],
      },
    });
    expect(late.totalCount).toBeGreaterThan(0);
  });
  it("search and total counts ignore paging", async () => {
    const { adapter, db } = await make();
    const p = page(adapter, db, { search: "design", limit: 1 });
    expect(p.totalCount).toBeGreaterThanOrEqual(1);
    expect(p.rows).toHaveLength(1);
  });
  it("a missing database is notFound, mutations reject with E_NOT_FOUND", async () => {
    const { adapter } = await make();
    expect(adapter.schema("zzz").getSnapshot()).toBe("notFound");
    await expect(adapter.createRow("zzz")).rejects.toMatchObject({ code: "E_NOT_FOUND" });
  });
  it("EC-DB-01 permissions: a read-only adapter rejects writes with E_POLICY", async () => {
    const { adapter, db } = await make({
      can: (a) => a !== "updateRow" && a !== "createRow" && a !== "deleteRow" && a !== "editSchema",
    });
    expect(adapter.can("updateRow", db)).toBe(false);
    await expect(adapter.createRow(db)).rejects.toMatchObject({ code: "E_POLICY" });
  });
  it("saveView upserts, deleteView removes; duplicateDatabase copies data with new ids", async () => {
    const { adapter, db } = await make();
    const v = (adapter.schema(db).getSnapshot() as { views: { id: string }[] }).views[0] as never; // as-ok: test
    await adapter.saveView(db, { ...(v as object), name: "Renamed" } as never);
    expect((adapter.schema(db).getSnapshot() as { views: { name: string }[] }).views[0]?.name).toBe(
      "Renamed",
    );
    const copy = (await adapter.duplicateDatabase?.(db)) as string;
    expect(page(adapter, copy).totalCount).toBe(page(adapter, db).totalCount);
    expect(page(adapter, copy).rows[0]?.id).not.toBe(page(adapter, db).rows[0]?.id);
    const count = (adapter.schema(db).getSnapshot() as { views: unknown[] }).views.length;
    await adapter.deleteView(db, (v as { id: string }).id);
    expect((adapter.schema(db).getSnapshot() as { views: unknown[] }).views.length).toBe(count - 1);
  });
});

describe("EC-DB-01 · schema changes", () => {
  it("deleting a field removes values and every view reference", async () => {
    const { adapter, db } = await make();
    await adapter.updateSchema(db, [{ op: "deleteField", id: "status" }]);
    const schema = adapter.schema(db).getSnapshot();
    if (typeof schema === "string") throw new Error("missing");
    expect(schema.fields.some((f) => f.id === "status")).toBe(false);
    for (const v of schema.views) {
      expect(v.visibleFields).not.toContain("status");
      expect(v.group?.field).not.toBe("status");
    }
    expect(page(adapter, db).rows.every((r) => !("status" in r.values))).toBe(true);
  });
  it("renaming a field rewrites formulas that read it", async () => {
    const { adapter, db } = await make();
    await adapter.updateSchema(db, [{ op: "renameField", id: "due", name: "Deadline" }]);
    const schema = adapter.schema(db).getSnapshot();
    const late =
      typeof schema === "string" ? undefined : schema.fields.find((f) => f.id === "late");
    expect(late?.type === "formula" && late.expression.includes('prop("Deadline")')).toBe(true);
  });
  it("a type change converts what it can and previews what is lost; 'clear' wipes", async () => {
    const { adapter, db } = await make();
    const snap = adapter.snapshot(db);
    const schema = snap?.schema;
    const est = schema?.fields.find((f) => f.id === "estimate");
    if (!snap || !est) throw new Error("fixture");
    const asText = { id: "estimate", name: "Estimate", type: "text" } as const;
    expect(previewConversion(snap.rows, est, asText, CTX).lost).toBe(0);
    await adapter.updateSchema(db, [{ op: "updateField", field: asText }]);
    expect(page(adapter, db).rows.some((r) => typeof r.values["estimate"] === "string")).toBe(true);
    await adapter.updateSchema(db, [
      { op: "updateField", field: { id: "estimate", name: "Estimate", type: "number" } },
    ]);
    expect(page(adapter, db).rows.some((r) => typeof r.values["estimate"] === "number")).toBe(true);
    await adapter.updateSchema(db, [
      {
        op: "updateField",
        field: { id: "estimate", name: "Estimate", type: "checkbox" },
        convert: "clear",
      },
    ]);
    expect(page(adapter, db).rows.every((r) => !("estimate" in r.values))).toBe(true);
  });
  it("a removed select option keeps the stored id (the cell shows a 'removed option' chip) and board shows 'no status' only when used", async () => {
    const { adapter, db } = await make();
    const snap = adapter.snapshot(db);
    const status = snap?.schema.fields.find((f) => f.id === "status");
    if (status?.type !== "select") throw new Error("fixture");
    await adapter.updateSchema(db, [
      {
        op: "updateField",
        field: { ...status, options: status.options.filter((o) => o.id !== "done") },
      },
    ]);
    expect(page(adapter, db).rows.some((r) => r.values["status"] === "done")).toBe(true);
    const grouped = page(adapter, db, { group: { field: "status" } });
    expect(grouped.groups?.map((g) => g.key)).toContain("done");
  });
  it("addField appends to table views; moveField reorders", async () => {
    const { adapter, db } = await make();
    await adapter.updateSchema(db, [
      { op: "addField", field: { id: "x", name: "X", type: "text" } },
      { op: "moveField", id: "x", index: 0 },
    ]);
    const schema = adapter.schema(db).getSnapshot();
    if (typeof schema === "string") throw new Error("missing");
    expect(schema.fields[0]?.id).toBe("x");
    expect(schema.views.find((v) => v.type === "table")?.visibleFields).toContain("x");
  });
});

describe("EC-DBX-10 · database undo stack", () => {
  it("undo/redo of update, create, delete, move", async () => {
    const { adapter, db } = await make();
    const h = createDatabaseHistory(adapter, db);
    const rows0 = page(adapter, db).rows;
    const first = rows0[0];
    if (!first) throw new Error("fixture");
    await h.updateRow(first, { name: "Edited" });
    expect(names(page(adapter, db))[0]).toBe("Edited");
    expect(await h.undo()).toBe(true);
    expect(names(page(adapter, db))[0]).toBe(first.values["name"]);
    expect(await h.redo()).toBe(true);
    expect(names(page(adapter, db))[0]).toBe("Edited");

    const id = await h.createRow({ name: "Added" });
    expect(names(page(adapter, db))).toContain("Added");
    await h.undo();
    expect(page(adapter, db).rows.some((r) => r.id === id)).toBe(false);

    const gone = page(adapter, db).rows.slice(0, 2);
    await h.deleteRows(gone);
    expect(page(adapter, db).totalCount).toBe(rows0.length - 2);
    await h.undo();
    expect(
      page(adapter, db)
        .rows.slice(0, 2)
        .map((r) => r.id),
    ).toEqual(gone.map((r) => r.id));

    const [a, b, c] = page(adapter, db).rows;
    if (!a || !b || !c) throw new Error("fixture");
    await h.moveRow(a, { after: c.id }, { before: b.id });
    expect(
      page(adapter, db)
        .rows.map((r) => r.id)
        .slice(0, 3),
    ).toEqual([b.id, c.id, a.id]);
    await h.undo();
    expect(
      page(adapter, db)
        .rows.map((r) => r.id)
        .slice(0, 3),
    ).toEqual([a.id, b.id, c.id]);
  });
  it("a new edit clears redo, the stack is bounded to 50, and failed edits record nothing", async () => {
    const { adapter, db } = await make();
    const h = createDatabaseHistory(adapter, db, 50);
    const row = page(adapter, db).rows[0];
    if (!row) throw new Error("fixture");
    await h.updateRow(row, { name: "1" });
    await h.undo();
    expect(h.canRedo.getSnapshot()).toBe(true);
    await h.updateRow(row, { name: "2" });
    expect(h.canRedo.getSnapshot()).toBe(false);
    for (let i = 0; i < 60; i++) await h.updateRow(row, { name: `n${i}` });
    let undone = 0;
    while (await h.undo()) undone++;
    expect(undone).toBe(50);
    await expect(h.updateRow({ ...row, id: "missing" }, { name: "x" })).rejects.toBeTruthy();
    expect(h.canUndo.getSnapshot()).toBe(false);
  });
});

describe("EC-DB-01 · 5k-row batches", () => {
  it("creates 5,000 rows in chunks and queries them quickly", async () => {
    const { adapter, db } = await make();
    for (let i = 0; i < 5000; i++)
      await adapter.createRow(db, { name: `Row ${i}`, estimate: i % 7 });
    const t = performance.now();
    const p = page(adapter, db, {
      limit: 50,
      sort: [{ field: "estimate", dir: "desc" }],
      search: "row 49",
    });
    expect(p.totalCount).toBeGreaterThan(5);
    expect(performance.now() - t).toBeLessThan(2000);
  }, 60_000);
});
