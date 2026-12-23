import type { BlockOps } from "../editor/blocks-ops.ts";
import { indexOf } from "../editor/blocks-ops.ts";
import type { BlockId } from "../ids/generate.ts";
import type { JSONObject } from "../internal/json.ts";
import { isRecord } from "../internal/json.ts";
import type { ContentEngine } from "../io/content-engine.ts";
import type { EditorState, ProseNode, Transaction } from "../kernel/index.ts";
import type { SearchEngine } from "../search/engine.ts";
import { buildReplacement } from "../search/replace.ts";
import { sortReport } from "../sorting/sort.ts";
import { hashJSON } from "../stores/hash.ts";
import type { Operation, OperationError } from "./types.ts";

/** Hash of a block (what `read_document` returns so `update_block` can detect staleness). */
export function blockHash(node: ProseNode): string {
  return hashJSON(node.toJSON());
}

/** Everything a handler needs. */
export interface OpContext {
  readonly state: EditorState;
  readonly engine: ContentEngine;
  readonly ops: BlockOps;
  readonly search: SearchEngine;
  readonly created: BlockId[];
  replaced: number;
  fail(code: OperationError["code"], message: string): false;
}

type Handler<K extends Operation["op"]> = (
  tr: Transaction,
  op: Extract<Operation, { op: K }>,
  ctx: OpContext,
) => boolean;

function markdownBlocks(engine: ContentEngine, markdown: string): readonly JSONObject[] {
  const content = engine.load(markdown, "markdown").json["content"];
  return Array.isArray(content) ? (content as JSONObject[]) : [];
}

const toInput = (b: JSONObject) => ({
  type: String(b["type"]),
  ...(isRecord(b["attrs"]) ? { attrs: b["attrs"] as Record<string, unknown> } : {}),
  ...(Array.isArray(b["content"]) ? { content: b["content"] as JSONObject[] } : {}),
});

const insertBlocks: Handler<"insert_blocks"> = (tr, op, ctx) => {
  const inputs =
    op.blocks ?? (op.markdown ? markdownBlocks(ctx.engine, op.markdown).map(toInput) : []);
  if (inputs.length === 0)
    return ctx.fail("E_INVALID_ARGUMENT", "insert_blocks needs `blocks` or `markdown`.");
  const ids = ctx.ops.insert(tr, inputs, op.position);
  if (!ids)
    return ctx.fail("E_NOT_FOUND", "Insert position not found or content not allowed there.");
  ctx.created.push(...ids);
  return true;
};

function replaceWithMarkdown(
  tr: Transaction,
  id: BlockId,
  markdown: string,
  ctx: OpContext,
): boolean {
  const entry = indexOf(tr.doc).get(id);
  const parsed = markdownBlocks(ctx.engine, markdown);
  const first = parsed[0];
  if (!entry || !first) return ctx.fail("E_INVALID_ARGUMENT", "markdown produced no blocks.");
  const schema = ctx.state.schema; // the editor's own schema (type identity matters for transactions)
  const attrs = { ...(isRecord(first["attrs"]) ? first["attrs"] : {}), id };
  const replacement = schema.nodeFromJSON({ ...first, attrs });
  tr.replaceWith(entry.pos, entry.pos + entry.node.nodeSize, replacement);
  const tail = parsed.slice(1).map((t) => schema.nodeFromJSON(t));
  if (tail.length > 0) tr.insert(tr.mapping.map(entry.pos) + replacement.nodeSize, tail);
  return true;
}

const updateBlock: Handler<"update_block"> = (tr, op, ctx) => {
  const entry = indexOf(tr.doc).get(op.id);
  if (!entry) return ctx.fail("E_NOT_FOUND", `Block ${op.id} does not exist.`);
  if (op.baseHash !== undefined && op.baseHash !== blockHash(entry.node)) {
    return ctx.fail("E_STALE", `Block ${op.id} changed since it was read.`);
  }
  if (op.markdown !== undefined) return replaceWithMarkdown(tr, op.id, op.markdown, ctx);
  const done = ctx.ops.update(tr, op.id, {
    ...(op.attrs ? { attrs: op.attrs } : {}),
    ...(op.text !== undefined ? { text: op.text } : {}),
    ...(op.content ? { content: op.content } : {}),
  });
  return done || ctx.fail("E_INVALID_ARGUMENT", `Block ${op.id} could not be updated.`);
};

const replaceText: Handler<"replace_text"> = (tr, op, ctx) => {
  const result = ctx.search.search(tr.doc, {
    term: op.find,
    mode: op.regex ? "regex" : "literal",
    caseSensitive: op.caseSensitive ?? false,
    unsafeNativeRegex: false,
    ...(op.scope ? { scope: { block: op.scope } } : {}),
  });
  if (result.error) return ctx.fail("E_INVALID_ARGUMENT", result.error.message);
  const matches = op.all === false ? result.matches.slice(0, 1) : result.matches;
  ctx.replaced += buildReplacement(
    ctx.state,
    matches,
    { text: op.replace, mode: "literal" },
    {},
    tr,
  ).report.replaced;
  return true;
};

/** One handler per operation; adding an operation means adding exactly one entry (exhaustive by type). */
export const HANDLERS: { readonly [K in Operation["op"]]: Handler<K> } = {
  insert_blocks: insertBlocks,
  update_block: updateBlock,
  delete_blocks: (tr, op, ctx) =>
    ctx.ops.remove(tr, op.ids) ||
    ctx.fail(
      "E_NOT_FOUND",
      "One or more blocks do not exist, or removal would invalidate the document.",
    ),
  move_blocks: (tr, op, ctx) =>
    ctx.ops.move(tr, op.ids, op.to) ||
    ctx.fail(
      "E_NOT_FOUND",
      "Blocks or destination not found, or the destination is inside a moved block.",
    ),
  turn_into: (tr, op, ctx) =>
    ctx.ops.turnInto(tr, op.ids, op.type, op.attrs) ||
    ctx.fail("E_INVALID_ARGUMENT", `Cannot turn blocks into "${op.type}".`),
  sort_blocks: (tr, op, ctx) => {
    const report = sortReport(tr, op.parent, op.options);
    if (report.refused === "not-found")
      return ctx.fail("E_NOT_FOUND", "The block to sort was not found or has no children.");
    if (report.refused === "merged-cells")
      return ctx.fail(
        "E_INVALID_ARGUMENT",
        "The table has merged rows in the part to sort; unmerge them first.",
      );
    if (report.refused === "column-out-of-range")
      return ctx.fail("E_INVALID_ARGUMENT", "The table has no such column.");
    return true;
  },
  replace_text: replaceText,
};
