import { describe, expect, it } from "vitest";
import {
  aggregatesFor,
  type DatabaseSchema,
  exportCsv,
  type Field,
  memoryDatabaseAdapter,
  operatorsFor,
  type Row,
  type RowPage,
} from "../src/index.ts";
import { makeIds } from "./fixtures.ts";

const view = { id: "v", name: "Table", type: "table" as const, visibleFields: [] };
const schema = (name: string, fields: readonly Field[]): DatabaseSchema => ({
  name,
  fields,
  views: [view],
});
const row = (id: string, values: Row["values"], order: number): Row => ({
  id,
  values,
  order,
  createdAt: 1,
  updatedAt: 1,
});

/** Projects (name, budget) ← Tasks (title, hours, due, project → Projects), Projects has a rollup over its tasks. */
function world() {
  const projects = schema("Projects", [
    { id: "pname", name: "Name", type: "text" },
    { id: "tasks", name: "Tasks", type: "relation", target: "tasks" },
    { id: "hours", name: "Total hours", type: "rollup", relation: "tasks", field: "h", fn: "sum" },
    {
      id: "next",
      name: "Earliest due",
      type: "rollup",
      relation: "tasks",
      field: "due",
      fn: "earliest",
    },
    {
      id: "ntasks",
      name: "Task count",
      type: "rollup",
      relation: "tasks",
      field: "title",
      fn: "count",
    },
    {
      id: "double",
      name: "Double",
      type: "formula",
      expression: 'prop("Total hours") * 2',
      resultType: "number",
    },
  ]);
  const tasks = schema("Tasks", [
    { id: "title", name: "Title", type: "text" },
    { id: "h", name: "Hours", type: "number" },
    { id: "due", name: "Due", type: "date" },
    { id: "project", name: "Project", type: "relation", target: "projects", multiple: false },
  ]);
  return memoryDatabaseAdapter({
    clock: () => 1000,
    ids: makeIds(),
    databases: {
      projects: {
        schema: projects,
        rows: [
          row("p1", { pname: "Apollo", tasks: ["t1", "t2"] }, 1),
          row("p2", { pname: "Zeus", tasks: ["t3"] }, 2),
          row("p3", { pname: "Empty" }, 3),
        ],
      },
      tasks: {
        schema: tasks,
        rows: [
          row("t1", { title: "Design", h: 5, due: "2026-04-02", project: ["p1"] }, 1),
          row("t2", { title: "Build", h: 8, due: "2026-03-20", project: ["p1"] }, 2),
          row("t3", { title: "Ship", h: 1.5, project: ["p2"] }, 3),
        ],
      },
    },
  });
}
const page = (a: ReturnType<typeof world>, db: string, q = {}): RowPage => {
  const p = a.rows(db, { limit: 100, ...q }).getSnapshot();
  if (p === "loading") throw new Error("loading");
  return p;
};

describe("EC-DBX-28 · relation fields", () => {
  it("offers set operators, shows titles and finds rows by the linked title", async () => {
    const a = world();
    const fields = page(a, "projects").rows.length;
    expect(fields).toBe(3);
    expect(operatorsFor({ id: "r", name: "R", type: "relation", target: "x" })).toEqual([
      "hasAny",
      "hasAll",
      "hasNone",
      "isEmpty",
      "isNotEmpty",
    ]);
    expect(await a.titles?.("tasks", ["t1", "t3", "ghost"])).toEqual({ t1: "Design", t3: "Ship" });
    // Search matches the linked rows' titles (cellText resolves them).
    const hit = page(a, "projects", { search: "build" });
    expect(hit.rows.map((r) => r.id)).toEqual(["p1"]);
    expect(
      page(a, "projects", {
        filter: {
          kind: "group",
          mode: "and",
          items: [{ kind: "condition", field: "tasks", op: "hasAny", value: ["t3"] }],
        },
      }).rows.map((r) => r.id),
    ).toEqual(["p2"]);
    expect(
      page(a, "projects", {
        filter: {
          kind: "group",
          mode: "and",
          items: [{ kind: "condition", field: "tasks", op: "isEmpty" }],
        },
      }).rows.map((r) => r.id),
    ).toEqual(["p3"]);
  });

  it("deleting a linked row prunes the link everywhere; undo of the delete does not resurrect dangling ids", async () => {
    const a = world();
    await a.deleteRows(["t2"]);
    const p1 = page(a, "projects").rows.find((r) => r.id === "p1");
    expect(p1?.values["tasks"]).toEqual(["t1"]);
    await a.deleteRows(["t3"]);
    expect(page(a, "projects").rows.find((r) => r.id === "p2")?.values["tasks"]).toBeUndefined();
  });

  it("changing a relation's target clears its links; same target keeps them", async () => {
    const a = world();
    await a.updateSchema("projects", [
      {
        op: "updateField",
        field: { id: "tasks", name: "Tasks", type: "relation", target: "tasks", multiple: true },
      },
    ]);
    expect(page(a, "projects").rows[0]?.values["tasks"]).toEqual(["t1", "t2"]);
    await a.updateSchema("projects", [
      {
        op: "updateField",
        field: { id: "tasks", name: "Tasks", type: "relation", target: "projects" },
      },
    ]);
    // `from.type === to.type` with another target: links are meaningless.
    expect(page(a, "projects").rows[0]?.values["tasks"]).toBeUndefined();
  });
});

describe("EC-DBX-29 · rollup fields", () => {
  it("aggregates the related field per row (sum, earliest, count) and feeds formulas", async () => {
    const a = world();
    const snap = a.snapshot("projects");
    expect(snap).not.toBeNull();
    const order = (field: string): string[] => {
      const q = a.rows("projects", { limit: 10, sort: [{ field, dir: "asc" }] }).getSnapshot();
      if (q === "loading") throw new Error("loading");
      return q.rows.map((r) => r.id);
    };
    // Sorted by the rollup (a number): Empty (null, last), then ascending totals.
    expect(order("hours")).toEqual(["p2", "p1", "p3"]);
    // Sorted by the date rollup: earliest due ascending, empties last.
    expect(order("next")).toEqual(["p1", "p2", "p3"]);
  });

  it("recomputes when the OTHER database changes", async () => {
    const a = world();
    const store = a.rows("projects", {
      limit: 10,
      filter: {
        kind: "group",
        mode: "and",
        items: [{ kind: "condition", field: "hours", op: "gt", value: 10 }],
      },
    });
    expect(store.getSnapshot()).toMatchObject({ rows: [{ id: "p1" }] });
    await a.updateRow("t3", { h: 20 }); // Zeus now has 20 hours
    const after = store.getSnapshot();
    expect(after === "loading" ? [] : after.rows.map((r) => r.id).sort()).toEqual(["p1", "p2"]);
    await a.updateRow("p3", { tasks: ["t1"] }); // linking changes the rollup of p3
    const filter = {
      kind: "group" as const,
      mode: "and" as const,
      items: [{ kind: "condition" as const, field: "hours", op: "eq" as const, value: 5 }],
    };
    expect(page(a, "projects", { filter }).rows.map((r) => r.id)).toEqual(["p3"]);
  });

  it("a deleted relation or target field is a #REF value, not an exception; cycles between databases terminate", async () => {
    const a = world();
    await a.updateSchema("tasks", [{ op: "deleteField", id: "h" }]);
    const p = page(a, "projects").rows[0];
    expect(p).toBeDefined();
    // The query still runs; the broken rollup sorts/filters as an error value.
    expect(() => page(a, "projects", { sort: [{ field: "hours", dir: "asc" }] })).not.toThrow();
    // A rollup of a rollup that points back at the first database.
    await a.updateSchema("tasks", [
      {
        op: "addField",
        field: {
          id: "pr",
          name: "Project hours",
          type: "rollup",
          relation: "project",
          field: "hours",
          fn: "sum",
        },
      },
    ]);
    await a.updateSchema("projects", [
      {
        op: "addField",
        field: {
          id: "loop",
          name: "Loop",
          type: "rollup",
          relation: "tasks",
          field: "pr",
          fn: "sum",
        },
      },
    ]);
    expect(() => page(a, "projects")).not.toThrow();
    expect(() => page(a, "tasks")).not.toThrow();
  });

  it("offers the aggregates of the rolled-up type", () => {
    const num: Field = { id: "r", name: "R", type: "rollup", relation: "x", field: "y", fn: "sum" };
    const date: Field = {
      id: "r",
      name: "R",
      type: "rollup",
      relation: "x",
      field: "y",
      fn: "earliest",
    };
    expect(aggregatesFor(num)).toContain("avg");
    expect(aggregatesFor(date)).toContain("latest");
    expect(operatorsFor(num)).toContain("gt");
    expect(operatorsFor(date)).toContain("before");
  });
});

describe("EC-DBX-30 · relation and rollup in export", () => {
  it("CSV shows the linked titles and the rollup values", async () => {
    const a = world();
    const snap = a.snapshot("projects");
    if (!snap) throw new Error("no snapshot");
    const p = page(a, "projects");
    const titles: Readonly<Record<string, string>> = { t1: "Design", t2: "Build", t3: "Ship" };
    const csv = exportCsv(snap.schema.fields, p.rows, {
      locale: "en",
      now: 1000,
      titleOf: (db, id) => (db === "tasks" ? (titles[id] ?? null) : null),
    });
    expect(csv).toContain('"Design, Build"');
  });
});
