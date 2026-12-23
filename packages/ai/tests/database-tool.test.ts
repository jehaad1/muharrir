import { createEditor } from "@muharrir/core";
import { describe, expect, it } from "vitest";
import { type DatabaseToolSource, databaseTools } from "../src/index.ts";
import type { ToolContext } from "../src/tools.ts";

const source: DatabaseToolSource = {
  list: async () => [{ id: "db1", name: "Tasks" }],
  schema: async (id) =>
    id === "db1"
      ? {
          name: "Tasks",
          fields: [
            { name: "Name", type: "text" },
            { name: "Status", type: "select", options: ["To do", "Done"] },
          ],
          views: ["Table"],
        }
      : null,
  query: async (id, q) => {
    if (id !== "db1") return { ok: false, message: "No database." };
    if (q.filter?.some((c) => c.field === "Nope"))
      return { ok: false, message: 'Unknown field "Nope".' };
    const rows = Array.from({ length: 60 }, (_, i) => ({
      Name: `Task ${i}`,
      Status: i % 2 ? "Done" : "To do",
      Secret: "ssn 123-45-6789",
    }));
    return { ok: true, total: rows.length, rows: rows.slice(0, q.limit) };
  },
};

const ctx = (): ToolContext => ({
  editor: createEditor({
    preset: "blocks",
    policy: { redact: (t: string) => t.replace(/\d{3}-\d{2}-\d{4}/g, "[ssn]") } as never,
  }),
  edit: () => ({ ok: true }),
  signal: new AbortController().signal,
});
const [describeTool, queryTool] = databaseTools(source);

describe("EC-AIX-14 · query_database / describe_database tools", () => {
  it("are read-only, schema-described and validated", () => {
    expect(describeTool?.readOnly).toBe(true);
    expect(queryTool?.readOnly).toBe(true);
    const schema = queryTool?.inputSchema as { required?: string[] } | undefined; // as-ok: JSON schema literal
    expect(schema?.required).toEqual(["databaseId"]);
  });
  it("describe lists and describes databases; unknown ids give a hint", async () => {
    const c = ctx();
    expect(await describeTool?.run({}, c)).toMatchObject({
      ok: true,
      databases: [{ id: "db1", name: "Tasks" }],
    });
    expect(await describeTool?.run({ databaseId: "db1" }, c)).toMatchObject({
      ok: true,
      fields: [{ name: "Name" }, { name: "Status", options: ["To do", "Done"] }],
    });
    expect(await describeTool?.run({ databaseId: "zz" }, c)).toMatchObject({
      ok: false,
      error: { code: "E_NOT_FOUND" },
    });
  });
  it("query caps rows at 50, reports truncation and redacts every cell through the policy", async () => {
    const r = await queryTool?.run({ databaseId: "db1", limit: 500 }, ctx());
    expect(r).toMatchObject({ ok: true, total: 60, returned: 50, truncated: true });
    expect(JSON.stringify(r)).not.toContain("123-45-6789");
    expect(JSON.stringify(r)).toContain("[ssn]");
  });
  it("source errors are returned as values with a hint, never thrown", async () => {
    const r = await queryTool?.run(
      { databaseId: "db1", filter: [{ field: "Nope", op: "is" }] },
      ctx(),
    );
    expect(r).toMatchObject({
      ok: false,
      error: { code: "E_INVALID_ARGUMENT", hint: expect.stringContaining("describe_database") },
    });
  });
  it("clips very long cells", async () => {
    const long: DatabaseToolSource = {
      ...source,
      query: async () => ({ ok: true, total: 1, rows: [{ Name: "x".repeat(5000) }] }),
    };
    const r = await databaseTools(long)[1]?.run({ databaseId: "db1" }, ctx());
    const cell = JSON.stringify(r).length;
    expect(cell).toBeLessThan(1000);
  });
});
