import { describe, expect, it } from "vitest";
import type { BlockId, JSONObject, Operation } from "../src/index.ts";
import { applyOperations, createEditor } from "../src/index.ts";

const para = (text: string): JSONObject => ({
  type: "paragraph",
  content: [{ type: "text", text }],
});
const make = (preset: "blocks" | "chat" | "mini" = "blocks", ...blocks: JSONObject[]) =>
  createEditor({
    preset,
    content: { type: "doc", content: blocks.length ? blocks : [para("one"), para("two")] },
  });
const id = (e: ReturnType<typeof make>, n: number): BlockId => e.blocks.list()[n]?.id as BlockId;

describe("agent manifest & schemas", () => {
  it("lists exactly what THIS editor supports (a disabled feature is not offered)", () => {
    const blocks = make("blocks").agent.manifest();
    const chat = make("chat").agent.manifest();
    expect(blocks.features.map((f) => f.id)).toContain("heading");
    expect(chat.features.map((f) => f.id)).not.toContain("heading");
    expect(chat.nodes.map((n) => n.name)).not.toContain("heading");
    expect(chat.operations).toContain("replace_text");
    const prompt = make("chat").agent.prompt();
    expect(prompt).toContain("`blockquote`");
    expect(prompt).not.toContain("`heading`");
  });

  it("derives a JSON Schema from the live schema with allowed children", () => {
    const schema = make("blocks").agent.documentSchema() as {
      $defs: Record<string, { properties: Record<string, unknown> }>;
    };
    expect(Object.keys(schema.$defs)).toEqual(
      expect.arrayContaining(["node_paragraph", "node_heading", "node_bulletList", "mark"]),
    );
    const list = schema.$defs["node_bulletList"]?.properties["content"] as {
      items: { oneOf: { $ref: string }[] };
    };
    expect(list.items.oneOf.map((r) => r.$ref)).toEqual(["#/$defs/node_listItem"]);
    expect(Object.keys(make("mini").agent.documentSchema()["$defs"] as object)).not.toContain(
      "node_heading",
    );
    expect(Object.keys(make().agent.operationSchemas())).toContain("insert_blocks");
  });
});

describe("agent operations", () => {
  it("applies several operations as ONE transaction / ONE undo step, addressing blocks by id", () => {
    const e = make();
    const [a, b] = [id(e, 0), id(e, 1)];
    const before = e.getText();
    const report = e.agent.applyOperations([
      { op: "update_block", id: a, text: "ONE!" },
      { op: "insert_blocks", position: { after: b }, markdown: "# Title\n\n- x\n- y" },
      { op: "move_blocks", ids: [b], to: { before: a } },
      { op: "replace_text", find: "x", replace: "z" },
    ]);
    expect(report.errors).toEqual([]);
    expect(report.applied).toBe(4);
    expect(report.created.length).toBeGreaterThanOrEqual(2);
    expect(report.replaced).toBe(1);
    expect(e.getText()).toBe("two\n\nONE!\n\nTitle\n\nz\n\ny");
    expect(e.commands.undo()).toBe(true);
    expect(e.getText()).toBe(before);
  });

  it("is atomic by default: one failing operation rolls everything back", () => {
    const e = make();
    const before = JSON.stringify(e.getJSON({ compact: false }));
    const report = e.agent.applyOperations([
      { op: "update_block", id: id(e, 0), text: "changed" },
      { op: "delete_blocks", ids: ["nonexistent1" as BlockId] },
    ]);
    expect(report.committed).toBe(false);
    expect(report.applied).toBe(0);
    expect(report.errors).toEqual([expect.objectContaining({ index: 1, code: "E_NOT_FOUND" })]);
    expect(JSON.stringify(e.getJSON({ compact: false }))).toBe(before);
  });

  it("partial mode applies what it can and reports the rest, still in one step", () => {
    const e = make();
    const report = e.agent.applyOperations(
      [
        { op: "update_block", id: id(e, 0), text: "A" },
        { op: "delete_blocks", ids: ["nonexistent1" as BlockId] },
        { op: "update_block", id: id(e, 1), text: "B" },
      ],
      { atomic: false },
    );
    expect(report.applied).toBe(2);
    expect(report.errors).toHaveLength(1);
    expect(e.getText()).toBe("A\n\nB");
    e.commands.undo();
    expect(e.getText()).toBe("one\n\ntwo");
  });

  it("update_block with a stale baseHash is rejected (optimistic concurrency)", () => {
    const e = make();
    const target = id(e, 0);
    const hash = e.agent.blockHash(target) as string;
    e.blocks.update(target, { text: "someone else edited" });
    const r = e.agent.applyOperations([
      { op: "update_block", id: target, text: "agent edit", baseHash: hash },
    ]);
    expect(r.errors[0]?.code).toBe("E_STALE");
    expect(e.getText()).toContain("someone else edited");
    const fresh = e.agent.blockHash(target) as string;
    expect(
      e.agent.applyOperations([
        { op: "update_block", id: target, text: "agent edit", baseHash: fresh },
      ]).errors,
    ).toEqual([]);
  });

  it("validates input: unknown operations, missing content, illegal positions are typed errors, never throws", () => {
    const e = make();
    const bad = [
      { op: "explode" },
      { op: "insert_blocks", position: { after: id(e, 0) } },
      {
        op: "insert_blocks",
        position: { after: "missing12345" },
        blocks: [{ type: "paragraph", text: "x" }],
      },
      { op: "turn_into", ids: [id(e, 0)], type: "doesNotExist" },
    ] as unknown as Operation[];
    const r = e.agent.applyOperations(bad, { atomic: false });
    expect(r.errors.map((x) => x.code)).toEqual([
      "E_INVALID_ARGUMENT",
      "E_INVALID_ARGUMENT",
      "E_NOT_FOUND",
      "E_INVALID_ARGUMENT",
    ]);
  });

  it("refuses edits in read-only mode (typed error, document untouched)", () => {
    const e = createEditor({ content: { type: "doc", content: [para("x")] }, mode: "readOnly" });
    const r = e.agent.applyOperations([
      { op: "update_block", id: e.blocks.list()[0]?.id as BlockId, text: "y" },
    ]);
    expect(r.errors[0]?.code).toBe("E_POLICY");
    expect(e.getText()).toBe("x");
  });

  it("[EC-FND-33-adjacent] hostile model output is sanitized through the same schema pipeline", () => {
    const e = make();
    e.agent.applyOperations([
      {
        op: "insert_blocks",
        position: { endOf: "doc" },
        blocks: [
          {
            type: "paragraph",
            content: [
              {
                type: "text",
                text: "x",
                marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }],
              } as never,
            ],
          },
        ],
      },
    ]);
    expect(e.getHTML()).not.toContain("javascript");
  });
});

describe("headless executor", () => {
  it("applyOperations(docJson, ops) works in Node without a DOM, with block changes", () => {
    const doc = { type: "doc", content: [para("alpha"), para("beta")] };
    const probe = createEditor({ content: doc });
    const first = probe.blocks.list()[0]?.id as BlockId;
    // ids are assigned at load: re-run with ids present in the JSON so the operation can address them.
    const withIds = probe.getJSON({ compact: false });
    const result = applyOperations(withIds, [
      { op: "update_block", id: first, text: "ALPHA" },
      {
        op: "insert_blocks",
        position: { endOf: "doc" },
        blocks: [{ type: "heading", attrs: { level: 2 }, text: "End" }],
      },
    ]);
    expect(result.report.errors).toEqual([]);
    expect(JSON.stringify(result.json)).toContain("ALPHA");
    expect(JSON.stringify(result.json)).toContain("End");
    expect(result.changes.map((c) => c.kind).sort()).toEqual(["insert", "update"]);
    expect(typeof document).toBe("undefined");
  });
});
