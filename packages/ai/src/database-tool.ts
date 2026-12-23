import type { AgentTool, ToolContext, ToolResult } from "./tools.ts";

/** A field as the model sees it. */
export interface ToolField {
  readonly name: string;
  readonly type: string;
  /** Option labels of select fields. */
  readonly options?: readonly string[];
}

/** One filter condition by field NAME (the model never sees internal ids). */
export interface ToolCondition {
  readonly field: string;
  readonly op: string;
  readonly value?: unknown;
}

/** What `query_database` asks of the host. */
export interface ToolQuery {
  readonly search?: string;
  readonly filter?: readonly ToolCondition[];
  readonly sort?: readonly { readonly field: string; readonly dir: "asc" | "desc" }[];
  readonly fields?: readonly string[];
  readonly limit: number;
}

/**
 * The host's databases as the AI sees them. `@muharrir/database` implements this over a `DatabaseAdapter` (so the user's
 * permissions apply: the adapter decides what rows exist for this viewer); anything else can implement it too.
 */
export interface DatabaseToolSource {
  /** Databases the model may read (id + title). */
  list?(): Promise<readonly { readonly id: string; readonly name: string }[]>;
  schema(databaseId: string): Promise<{
    readonly name: string;
    readonly fields: readonly ToolField[];
    readonly views: readonly string[];
  } | null>;
  /** Rows as display text per field name. Returns `ok:false` with a message the model can act on (unknown field, bad operator). */
  query(
    databaseId: string,
    query: ToolQuery,
  ): Promise<
    | {
        readonly ok: true;
        readonly total: number;
        readonly rows: readonly Readonly<Record<string, string>>[];
      }
    | { readonly ok: false; readonly message: string }
  >;
}

const fail = (code: string, message: string, hint?: string): ToolResult => ({
  ok: false,
  error: { code, message, ...(hint ? { hint } : {}) },
});

/** Hard caps: a tool result is context for the model, not an export. */
const MAX_ROWS = 50;
const MAX_CELL = 300;

const redact = (ctx: ToolContext, text: string): string =>
  ctx.editor.policy.redact(text.length > MAX_CELL ? `${text.slice(0, MAX_CELL)}…` : text, "ai");

/**
 * `describe_database` and `query_database`: read-only tools that let the agent look at database rows with the user's own
 * permissions ("what is overdue?", "summarize the open tasks"). Rows come back as display text keyed by field name, at
 * most 50 per call, each cell clipped and passed through the host's redaction policy. Writing rows is deliberately not
 * offered here (use a host tool with its own confirmation).
 *
 * @example
 * <AIAssistant agent={{ tools: [...databaseTools(source)] }} />
 * @since 1.0.0
 */
export function databaseTools(source: DatabaseToolSource): readonly AgentTool[] {
  return [
    {
      name: "describe_database",
      description:
        "List the databases the user can read, or describe one database: its fields (name, type, select options) and views.",
      inputSchema: {
        type: "object",
        properties: { databaseId: { type: "string" } },
        additionalProperties: false,
      },
      readOnly: true,
      run: async (args, ctx) => {
        const id = typeof args["databaseId"] === "string" ? args["databaseId"] : undefined;
        if (!id) {
          const list = (await source.list?.()) ?? [];
          return {
            ok: true,
            databases: list.map((d) => ({ id: d.id, name: redact(ctx, d.name) })),
          };
        }
        const schema = await source.schema(id);
        if (!schema)
          return fail(
            "E_NOT_FOUND",
            `No database "${id}" is available.`,
            "Call describe_database without arguments to list databases.",
          );
        return {
          ok: true,
          name: redact(ctx, schema.name),
          fields: schema.fields.map((f) => ({
            name: redact(ctx, f.name),
            type: f.type,
            ...(f.options ? { options: f.options.map((o) => redact(ctx, o)) } : {}),
          })),
          views: schema.views.map((v) => redact(ctx, v)),
        };
      },
    },
    {
      name: "query_database",
      description:
        "Read rows of a database as text. Filter by field name (operators: is, isNot, contains, notContains, startsWith, endsWith, isEmpty, isNotEmpty, eq, neq, gt, gte, lt, lte, before, after, hasAny, hasAll, hasNone, checked, unchecked), sort, search; at most 50 rows per call.",
      inputSchema: {
        type: "object",
        required: ["databaseId"],
        properties: {
          databaseId: { type: "string", minLength: 1 },
          search: { type: "string" },
          filter: {
            type: "array",
            items: {
              type: "object",
              required: ["field", "op"],
              properties: { field: { type: "string" }, op: { type: "string" }, value: {} },
              additionalProperties: false,
            },
          },
          sort: {
            type: "array",
            items: {
              type: "object",
              required: ["field"],
              properties: { field: { type: "string" }, dir: { enum: ["asc", "desc"] } },
              additionalProperties: false,
            },
          },
          fields: { type: "array", items: { type: "string" } },
          limit: { type: "integer" },
        },
        additionalProperties: false,
      },
      readOnly: true,
      run: async (args, ctx) => {
        const databaseId = String(args["databaseId"]);
        const limit =
          typeof args["limit"] === "number"
            ? Math.max(1, Math.min(MAX_ROWS, Math.trunc(args["limit"])))
            : 20;
        const result = await source.query(databaseId, {
          limit,
          ...(typeof args["search"] === "string" && args["search"] !== ""
            ? { search: args["search"] }
            : {}),
          ...(Array.isArray(args["filter"])
            ? { filter: args["filter"] as readonly ToolCondition[] }
            : {}), // as-ok: validated against the schema
          ...(Array.isArray(args["sort"])
            ? {
                sort: (args["sort"] as readonly { field: string; dir?: "asc" | "desc" }[]).map(
                  (s) => ({ field: s.field, dir: s.dir ?? "asc" }),
                ),
              }
            : {}), // as-ok: validated against the schema
          ...(Array.isArray(args["fields"]) ? { fields: args["fields"] as readonly string[] } : {}), // as-ok: validated against the schema
        });
        if (!result.ok)
          return fail(
            "E_INVALID_ARGUMENT",
            result.message,
            "Call describe_database to see field names and select options.",
          );
        return {
          ok: true,
          total: result.total,
          returned: result.rows.length,
          truncated: result.total > result.rows.length,
          rows: result.rows.map((row) =>
            Object.fromEntries(
              Object.entries(row).map(([k, v]) => [redact(ctx, k), redact(ctx, v)]),
            ),
          ),
        };
      },
    },
  ];
}
