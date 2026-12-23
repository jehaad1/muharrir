import { applyOperationsToState, blockHash } from "../agent/apply.ts";
import { documentJsonSchema, operationSchemas } from "../agent/json-schema.ts";
import { buildManifest, manifestToPrompt } from "../agent/manifest.ts";
import type { ApplyReport, SerializedBlock } from "../agent/types.ts";
import { type BlockId, isBlockId } from "../ids/generate.ts";
import type { JSONObject } from "../internal/json.ts";
import type { ContentEngine } from "../io/content-engine.ts";
import { closeHistory, type Kernel } from "../kernel/index.ts";
import { indexOf } from "./blocks-ops.ts";
import type { Compiled } from "./compile.ts";
import { type GuardState, lastRefusal, SOURCE_META } from "./mode-guard.ts";
import type { MuharrirEditor } from "./types.ts";

/** Dependencies of the agent surface. */
export interface AgentDeps {
  readonly kernel: Kernel;
  readonly compiled: Compiled;
  readonly engine: ContentEngine;
  readonly guard: GuardState;
  editable(): boolean;
  readonly presetId: string;
}

/** `editor.agent`: manifest, schemas and the atomic operation executor. */
export function createAgentApi(deps: AgentDeps): MuharrirEditor["agent"] {
  const { kernel, compiled } = deps;
  return {
    manifest: () => buildManifest(compiled, deps.presetId),
    prompt: () => manifestToPrompt(buildManifest(compiled, deps.presetId)),
    documentSchema: () => documentJsonSchema(compiled),
    operationSchemas: () => operationSchemas(),
    blockHash: (id) => {
      const entry = indexOf(kernel.state.doc).get(id);
      return entry ? blockHash(entry.node) : null;
    },
    parseMarkdown(markdown) {
      const content = deps.engine.load(markdown, "markdown").json["content"];
      return Array.isArray(content) ? (content as JSONObject[]) : []; // as-ok: normalized JSON
    },
    replaceRange(range, markdown, options) {
      const none = (message: string): ApplyReport => ({
        applied: 0,
        created: [],
        replaced: 0,
        committed: false,
        errors: [{ index: 0, op: "replaceRange", code: "E_INVALID_ARGUMENT", message }],
      });
      if (!deps.editable()) return none(`Mode "${deps.guard.mode}" does not allow edits.`);
      if (markdown.trim() === "") return none("Nothing to insert.");
      const blocks = deps.engine.load(markdown, "markdown").json["content"];
      if (!Array.isArray(blocks) || blocks.length === 0) return none("Nothing to insert.");
      const { doc, schema } = kernel.state;
      const size = doc.content.size;
      const from = Math.max(0, Math.min(size, range.from));
      const to = Math.max(from, Math.min(size, range.to));
      const $from = doc.resolve(from);
      const $to = doc.resolve(to);
      const first = blocks[0] as JSONObject; // as-ok: normalized JSON
      const tr = kernel.state.tr;
      try {
        if (
          $from.parent === $to.parent &&
          $from.parent.isTextblock &&
          blocks.length === 1 &&
          (first["type"] === "paragraph" || first["type"] === "heading")
        ) {
          // Inline replacement: the text changes, the block (type, id, attributes) stays.
          tr.replaceWith(
            from,
            to,
            schema.nodeFromJSON({ type: "paragraph", content: first["content"] ?? [] }).content,
          );
        } else {
          // Several blocks (or a range across blocks): swap the whole top-level blocks that the range touches.
          const start = $from.depth > 0 ? $from.before(1) : from;
          const end = $to.depth > 0 ? $to.after(1) : to;
          tr.replaceWith(
            start,
            end,
            blocks.map((b) => schema.nodeFromJSON(b as JSONObject)),
          ); // as-ok: normalized JSON
        }
      } catch (error) {
        return none(error instanceof Error ? error.message : "The replacement does not fit here.");
      }
      tr.setMeta(SOURCE_META, "agent");
      if (options?.history === "join") tr.setMeta("appendedTransaction", kernel.state.tr);
      else closeHistory(tr);
      if (!kernel.dispatch(tr))
        return none("The change was vetoed by a transaction guard (mode or limits).");
      return { applied: 1, created: [], replaced: 0, committed: true, errors: [] };
    },
    serializeBlocks() {
      const out: SerializedBlock[] = [];
      kernel.state.doc.forEach((node, offset) => {
        const id = node.attrs["id"];
        if (typeof id !== "string" || !isBlockId(id)) return;
        const json = { type: "doc", content: [node.toJSON()] } as JSONObject; // as-ok: node JSON
        out.push({
          id: id as BlockId, // as-ok: validated by isBlockId
          type: node.type.name,
          markdown: deps.engine.toMarkdown(json).output.trim(),
          hash: blockHash(node),
          from: offset,
          to: offset + node.nodeSize,
        });
      });
      return out;
    },
    applyOperations(operations, options) {
      if (!deps.editable()) {
        return {
          applied: 0,
          created: [],
          replaced: 0,
          committed: false,
          errors: [
            {
              index: 0,
              op: "*",
              code: "E_POLICY",
              message: `Mode "${deps.guard.mode}" does not allow edits.`,
            },
          ],
        };
      }
      const { tr, report } = applyOperationsToState(
        kernel.state,
        operations,
        { engine: deps.engine, newId: compiled.newId },
        options,
      );
      if (tr) {
        tr.setMeta(SOURCE_META, "agent");
        // A run's later calls merge into the first one's undo step (prosemirror-history treats `appendedTransaction` as "same group").
        if (options?.history === "join") tr.setMeta("appendedTransaction", kernel.state.tr);
        else closeHistory(tr);
        deps.guard.refused = null;
        if (!kernel.dispatch(tr)) {
          const limit = lastRefusal(deps.guard);
          return {
            applied: 0,
            created: [],
            replaced: 0,
            committed: false,
            errors: [
              {
                index: 0,
                op: "*",
                // EC-LIM-03: a content limit is reported as such (same code as the host's `notice`), not as a generic veto.
                code: limit ? "E_LIMIT" : "E_POLICY",
                message: limit
                  ? `The change would exceed the ${limit.kind} limit (${limit.max}).`
                  : "The change was vetoed by a transaction guard (mode or limits).",
              },
            ],
          };
        }
      }
      return report;
    },
  };
}
