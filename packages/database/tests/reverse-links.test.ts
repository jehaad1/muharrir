import { describe, expect, it } from "vitest";
import { type DatabaseSchema, type Field, memoryDatabaseAdapter, type Row } from "../src/index.ts";
import { makeIds } from "./fixtures.ts";

const view = { id: "v", name: "Table", type: "table" as const, visibleFields: ["name"] };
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

/** Projects ↔ Tasks: `tasks` (many) on Projects is paired with `project` on Tasks. */
function world(opts: { projectMultiple?: boolean } = {}) {
  const projects = schema("Projects", [
    { id: "name", name: "Name", type: "text" },
    { id: "tasks", name: "Tasks", type: "relation", target: "tasks", reverse: "project" },
  ]);
  const tasks = schema("Tasks", [
    { id: "name", name: "Name", type: "text" },
    {
      id: "project",
      name: "Project",
      type: "relation",
      target: "projects",
      multiple: opts.projectMultiple ?? false,
      reverse: "tasks",
    },
  ]);
  return memoryDatabaseAdapter({
    clock: () => 5,
    ids: makeIds(),
    databases: {
      projects: {
        schema: projects,
        rows: [row("p1", { name: "Apollo" }, 1), row("p2", { name: "Zeus" }, 2)],
      },
      tasks: {
        schema: tasks,
        rows: [
          row("t1", { name: "Spec" }, 1),
          row("t2", { name: "Ship" }, 2),
          row("t3", { name: "Plan" }, 3),
        ],
      },
    },
  });
}
const cell = (a: ReturnType<typeof world>, db: string, rowId: string, field: string): unknown =>
  a.snapshot(db)?.rows.find((r) => r.id === rowId)?.values[field];

describe("EC-DBX-44 · two-way relations", () => {
  it("linking on one side fills the other; unlinking removes it", async () => {
    const a = world();
    await a.updateRow("p1", { tasks: ["t1", "t2"] });
    expect(cell(a, "tasks", "t1", "project")).toEqual(["p1"]);
    expect(cell(a, "tasks", "t2", "project")).toEqual(["p1"]);
    await a.updateRow("p1", { tasks: ["t2"] });
    expect(cell(a, "tasks", "t1", "project")).toBeUndefined();
    expect(cell(a, "tasks", "t2", "project")).toEqual(["p1"]);
  });

  it("editing the partner side updates the first side too", async () => {
    const a = world();
    await a.updateRow("t3", { project: ["p2"] });
    expect(cell(a, "projects", "p2", "tasks")).toEqual(["t3"]);
    await a.updateRow("t3", { project: null });
    expect(cell(a, "projects", "p2", "tasks")).toBeUndefined();
  });

  it("a single-link partner takes the new link and the previous owner loses its forward link", async () => {
    const a = world(); // Tasks.project holds at most one project
    await a.updateRow("p1", { tasks: ["t1"] });
    await a.updateRow("p2", { tasks: ["t1"] }); // t1 moves from Apollo to Zeus
    expect(cell(a, "tasks", "t1", "project")).toEqual(["p2"]);
    expect(cell(a, "projects", "p1", "tasks")).toBeUndefined();
    expect(cell(a, "projects", "p2", "tasks")).toEqual(["t1"]);
  });

  it("new rows with links and restored rows are mirrored; deleting a row removes its back-links", async () => {
    const a = world();
    const id = await a.createRow("projects", { name: "New", tasks: ["t1"] });
    expect(cell(a, "tasks", "t1", "project")).toEqual([id]);
    const gone = a.snapshot("projects")?.rows.find((r) => r.id === id);
    await a.deleteRows([id]);
    expect(cell(a, "tasks", "t1", "project")).toBeUndefined();
    if (gone) await a.restoreRows?.("projects", [gone]);
    expect(cell(a, "tasks", "t1", "project")).toEqual([id]);
  });

  it("creating a pairing on a field with data creates the partner field and backfills it; removing the field unpairs", async () => {
    const a = memoryDatabaseAdapter({
      clock: () => 5,
      ids: makeIds(),
      databases: {
        projects: {
          schema: schema("Projects", [
            { id: "name", name: "Name", type: "text" },
            { id: "tasks", name: "Tasks", type: "relation", target: "tasks" },
          ]),
          rows: [row("p1", { name: "Apollo", tasks: ["t1", "t2"] }, 1)],
        },
        tasks: {
          schema: schema("Tasks", [{ id: "name", name: "Name", type: "text" }]),
          rows: [row("t1", { name: "Spec" }, 1), row("t2", { name: "Ship" }, 2)],
        },
      },
    });
    const forward = a.snapshot("projects")?.schema.fields.find((f) => f.id === "tasks") as Extract<
      Field,
      { type: "relation" }
    >;
    await a.updateSchema("projects", [
      { op: "updateField", field: { ...forward, reverse: "projectsBack", reverseName: "Project" } },
    ]);
    const partner = a.snapshot("tasks")?.schema.fields.find((f) => f.id === "projectsBack");
    expect(partner).toMatchObject({
      name: "Project",
      type: "relation",
      target: "projects",
      reverse: "tasks",
    });
    expect(cell(a, "tasks", "t1", "projectsBack")).toEqual(["p1"]);
    expect(cell(a, "tasks", "t2", "projectsBack")).toEqual(["p1"]);
    // Deleting the first side keeps the partner and its data, as a plain one-way relation.
    await a.updateSchema("projects", [{ op: "deleteField", id: "tasks" }]);
    const kept = a.snapshot("tasks")?.schema.fields.find((f) => f.id === "projectsBack");
    expect(kept).toBeDefined();
    expect((kept as { reverse?: string }).reverse).toBeUndefined();
    expect(cell(a, "tasks", "t1", "projectsBack")).toEqual(["p1"]);
  });
});
