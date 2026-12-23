import type { JSONObject, MuharrirEditor, Operation } from "@muharrir/core";
import type { AIToolSpec, JSONSchema } from "./protocol.ts";

/** Result of a tool: data for the model. Errors are values, never exceptions across the loop. */
export type ToolResult =
  | ({ readonly ok: true } & Readonly<Record<string, unknown>>)
  | {
      readonly ok: false;
      readonly error: { readonly code: string; readonly message: string; readonly hint?: string };
    };

/** What a tool can do while a run is in progress. */
export interface ToolContext {
  readonly editor: MuharrirEditor;
  /**
   * Apply (or stage, in review mode) document operations. Tools never touch the editor directly, so review,
   * autoApply, limits and the single undo group are enforced in one place.
   */
  edit(operations: readonly Operation[], summary: string): ToolResult;
  readonly signal: AbortSignal;
}

/** A tool the model may call. */
export interface AgentTool {
  readonly name: string;
  /**
   * What the activity list calls it, in the reader's language ("Searching your pages"); its name when absent.
   *
   * @since 1.0.0
   */
  readonly label?: string;
  readonly description: string;
  readonly inputSchema: JSONSchema;
  /** Needs the user's confirmation when edits apply immediately (`autoApply`). */
  readonly destructive?: boolean;
  /** Reads only: never counted as an edit, allowed in every mode. */
  readonly readOnly?: boolean;
  run(args: Readonly<Record<string, unknown>>, ctx: ToolContext): ToolResult | Promise<ToolResult>;
}

/**
 * Declare a host tool (`search_pages`, `read_page`, …). Inputs are validated against `inputSchema` before `run`.
 * @example
 * ```tsx
 * import { defineAgentTool } from "@muharrir/ai";
 *
 * export const weather = defineAgentTool({
 *   name: "weather",
 *   description: "The weather in a city",
 *   inputSchema: { type: "object", properties: { city: { type: "string" } }, required: ["city"] },
 *   run: async (args) => ({ ok: true, city: String(args["city"]), degrees: 24 }),
 * });
 * ```
 */
export function defineAgentTool(tool: AgentTool): AgentTool {
  return tool;
}

/** The tool as sent to the model. */
export const toSpec = (t: AgentTool): AIToolSpec => ({
  name: t.name,
  description: t.description,
  inputSchema: t.inputSchema,
});

/** Everything a tool returns to a model passes the host's redaction policy (docs/internals/reliability.md §4). */
const redacted = (editor: MuharrirEditor, text: string): string => editor.policy.redact(text, "ai");

const fail = (code: string, message: string, hint?: string): ToolResult => ({
  ok: false,
  error: { code, message, ...(hint ? { hint } : {}) },
});

const without = (schema: Record<string, unknown>, key: string): JSONSchema => {
  const { [key]: _drop, ...rest } = schema;
  const properties = { ...((rest["properties"] ?? {}) as Record<string, unknown>) }; // as-ok: schema JSON
  delete properties["op"];
  const required = ((rest["required"] ?? []) as string[]).filter((r) => r !== "op"); // as-ok: schema JSON
  return { ...rest, properties, required } as JSONSchema; // as-ok: schema JSON
};

/**
 * The built-in tool set for an editor: reads (`get_outline`, `read_document`, `read_blocks`, `search_document`) and
 * edits generated from the core operation schemas (`insert_blocks`, `update_block`, `replace_text`, `delete_blocks`,
 * `move_blocks`, `turn_into`) plus `add_comment` when the editor has a comment store. Only operations the editor
 * actually supports are offered.
 */
export function builtinTools(editor: MuharrirEditor): readonly AgentTool[] {
  const schemas = editor.agent.operationSchemas() as Readonly<
    Record<string, Record<string, unknown>>
  >; // as-ok: JSON schemas
  const supported = new Set(editor.agent.manifest().operations as readonly string[]);
  const tools: AgentTool[] = [
    {
      name: "get_outline",
      description: "List the headings of the document with their block ids.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      readOnly: true,
      run: (_a, ctx) => ({
        ok: true,
        headings: ctx.editor.agent
          .serializeBlocks()
          .filter((b) => b.type === "heading")
          .map((b) => ({ id: b.id, text: redacted(ctx.editor, b.markdown.replace(/^#+\s*/, "")) })),
      }),
    },
    {
      name: "read_document",
      description:
        "Read blocks as Markdown with their ids and hashes (pass the hash as baseHash when updating).",
      inputSchema: {
        type: "object",
        properties: {
          from: { type: "string" },
          to: { type: "string" },
          maxBlocks: { type: "integer" },
        },
        additionalProperties: false,
      },
      readOnly: true,
      run: (args, ctx) => {
        const all = ctx.editor.agent.serializeBlocks();
        const start =
          typeof args["from"] === "string" ? all.findIndex((b) => b.id === args["from"]) : 0;
        if (start < 0)
          return fail(
            "E_NOT_FOUND",
            `No block ${String(args["from"])}.`,
            "Call get_outline for valid ids.",
          );
        const end =
          typeof args["to"] === "string"
            ? all.findIndex((b) => b.id === args["to"])
            : all.length - 1;
        if (end < start)
          return fail("E_NOT_FOUND", `No block ${String(args["to"])} at or after "from".`);
        const max =
          typeof args["maxBlocks"] === "number"
            ? Math.max(1, Math.min(200, args["maxBlocks"]))
            : 100;
        const slice = all.slice(start, end + 1);
        return {
          ok: true,
          blocks: slice.slice(0, max).map((b) => ({
            id: b.id,
            type: b.type,
            markdown: redacted(ctx.editor, b.markdown),
            hash: b.hash,
          })),
          truncated: slice.length > max,
        };
      },
    },
    {
      name: "read_blocks",
      description: "Read specific blocks by id.",
      inputSchema: {
        type: "object",
        required: ["ids"],
        properties: { ids: { type: "array", items: { type: "string" }, minItems: 1 } },
        additionalProperties: false,
      },
      readOnly: true,
      run: (args, ctx) => {
        const wanted = new Set(args["ids"] as string[]); // as-ok: validated against the schema
        const found = ctx.editor.agent.serializeBlocks().filter((b) => wanted.has(b.id));
        const missing = [...wanted].filter((id) => !found.some((b) => b.id === id));
        return {
          ok: true,
          blocks: found.map((b) => ({
            id: b.id,
            type: b.type,
            markdown: redacted(ctx.editor, b.markdown),
            hash: b.hash,
          })),
          ...(missing.length ? { missing } : {}),
        };
      },
    },
    {
      name: "search_document",
      description: "Find text in the document; returns the blocks that contain it.",
      inputSchema: {
        type: "object",
        required: ["query"],
        properties: { query: { type: "string", minLength: 1 }, limit: { type: "integer" } },
        additionalProperties: false,
      },
      readOnly: true,
      run: (args, ctx) => {
        const q = String(args["query"]).toLocaleLowerCase();
        const limit =
          typeof args["limit"] === "number" ? Math.max(1, Math.min(50, args["limit"])) : 10;
        const matches = ctx.editor.agent
          .serializeBlocks()
          .filter((b) => b.markdown.toLocaleLowerCase().includes(q))
          .slice(0, limit)
          .map((b) => ({ blockId: b.id, quote: redacted(ctx.editor, b.markdown.slice(0, 160)) }));
        return { ok: true, matches };
      },
    },
  ];
  const describe: Record<string, string> = {
    insert_blocks:
      "Insert blocks (Markdown preferred) at a position. Never returns ids you can rely on in the same run.",
    update_block:
      "Replace the text or attributes of one block. Pass baseHash from read_document to avoid overwriting edits.",
    replace_text: "Find and replace text, optionally within one block.",
    delete_blocks: "Delete blocks by id.",
    move_blocks: "Move blocks to a position.",
    turn_into: "Change the type of blocks (paragraph → heading, …).",
  };
  for (const [op, description] of Object.entries(describe)) {
    const schema = schemas[op];
    if (!schema || !supported.has(op)) continue;
    tools.push({
      name: op,
      description,
      inputSchema: without(schema, "op"),
      ...(op === "delete_blocks" ? { destructive: true } : {}),
      run: (args, ctx) => ctx.edit([{ op, ...args } as unknown as Operation], `${op}`), // as-ok: validated against the op schema
    });
  }
  if (editor.comments.store) {
    tools.push({
      name: "add_comment",
      description: "Leave a comment on a block for the human to read (does not change the text).",
      inputSchema: {
        type: "object",
        required: ["blockId", "text"],
        properties: { blockId: { type: "string" }, text: { type: "string", minLength: 1 } },
        additionalProperties: false,
      },
      run: async (args, ctx) => {
        const body: JSONObject = {
          type: "doc",
          content: [{ type: "paragraph", content: [{ type: "text", text: String(args["text"]) }] }],
        };
        const result = await ctx.editor.comments.create(body, { blockId: String(args["blockId"]) });
        return result.ok
          ? { ok: true, threadId: result.value.id }
          : fail("E_POLICY", result.error.message);
      },
    });
  }
  return tools;
}
