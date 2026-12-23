import { describe, expect, it } from "vitest";
import { databaseAiSource, memoryDatabaseAdapter } from "../src/index.ts";
import { makeIds, NOW } from "./fixtures.ts";

const setup = async (): Promise<ReturnType<typeof databaseAiSource>> => {
  const adapter = memoryDatabaseAdapter({ clock: () => NOW, ids: makeIds() });
  const id = (await adapter.createDatabase?.({ name: "Tasks", template: "tasks" })) as string; // as-ok: adapter implements it
  const secret = (await adapter.createDatabase?.({ name: "Payroll", template: "crm" })) as string; // as-ok: adapter implements it
  expect(secret).not.toBe(id);
  return databaseAiSource(adapter, { databases: [id], now: () => NOW });
};

describe("EC-DBX-25 · AI database source (permissions, vocabulary, errors the model can fix)", () => {
  it("only allow-listed databases exist for the model", async () => {
    const src = await setup();
    const list = await src.list();
    expect(list.map((d) => d.name)).toEqual(["Tasks"]);
    const id = list[0]?.id as string; // as-ok: listed
    expect(await src.schema("r999")).toBeNull();
    expect((await src.query("someone-elses", { limit: 5 })).ok).toBe(false);
    const schema = await src.schema(id);
    expect(schema?.fields.map((f) => f.name)).toContain("Status");
    expect(schema?.fields.find((f) => f.name === "Status")?.options).toEqual([
      "To do",
      "In progress",
      "Done",
    ]);
  });
  it("filters by field name and option LABEL, sorts, searches and limits", async () => {
    const src = await setup();
    const id = (await src.list())[0]?.id as string; // as-ok: listed
    const open = await src.query(id, {
      limit: 10,
      filter: [{ field: "status", op: "isNot", value: "Done" }],
      sort: [{ field: "Due", dir: "asc" }],
      fields: ["Name", "Status"],
    });
    expect(open).toMatchObject({ ok: true, total: 5 });
    if (!open.ok) return;
    expect(open.rows[0]).toEqual({ Name: "Set up the deploy pipeline", Status: "To do" });
    const hit = await src.query(id, { limit: 1, search: "accessibility" });
    expect(hit.ok && hit.rows).toHaveLength(1);
    const late = await src.query(id, { limit: 10, filter: [{ field: "Late?", op: "isNotEmpty" }] });
    expect(late.ok && late.total).toBeGreaterThan(0);
  });
  it("bad field, option and operator come back as messages naming the valid choices", async () => {
    const src = await setup();
    const id = (await src.list())[0]?.id as string; // as-ok: listed
    const field = await src.query(id, {
      limit: 5,
      filter: [{ field: "Nope", op: "is", value: 1 }],
    });
    expect(field).toMatchObject({ ok: false });
    expect(!field.ok && field.message).toContain("Fields:");
    const option = await src.query(id, {
      limit: 5,
      filter: [{ field: "Status", op: "is", value: "Blocked" }],
    });
    expect(!option.ok && option.message).toContain("To do");
    const op = await src.query(id, {
      limit: 5,
      filter: [{ field: "Estimate (h)", op: "contains", value: "1" }],
    });
    expect(!op.ok && op.message).toContain("gte");
  });
});
