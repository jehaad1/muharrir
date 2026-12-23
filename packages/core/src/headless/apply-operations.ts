import type { ApplyOptions, ApplyReport, Operation } from "../agent/types.ts";
import type { SchemaOptions } from "../editor/compile.ts";
import { createEditor } from "../editor/create-editor.ts";
import type { JSONObject } from "../internal/json.ts";
import { agentService, sortService } from "../services.ts";

/** Result of the headless executor. */
export interface HeadlessApplyResult {
  readonly json: JSONObject;
  readonly report: ApplyReport;
  /** Block-level changes (insert/update/delete by id). */
  readonly changes: readonly {
    readonly kind: string;
    readonly id: string;
    readonly type: string;
  }[];
}

/**
 * Apply agent operations to a document JSON without a DOM (Node, Convex actions, edge functions).
 * The identical executor and validation as the in-editor path.
 */
export function applyOperations(
  doc: JSONObject,
  operations: readonly Operation[],
  schemaOptions: SchemaOptions = {},
  options: ApplyOptions = {},
): HeadlessApplyResult {
  // This function IS the agent executor: it installs the services it needs (the lean entry carries none by default).
  const editor = createEditor({
    ...schemaOptions,
    content: doc,
    services: { agent: agentService, sort: sortService },
  });
  try {
    const before = editor.getJSON({ compact: false });
    const report = editor.agent.applyOperations(operations, options);
    const changes: { kind: string; id: string; type: string }[] = [];
    editor.flush();
    const event = lastChange(editor, before);
    changes.push(...event);
    return { json: editor.getJSON(), report, changes };
  } finally {
    editor.destroy();
  }
}

function lastChange(
  editor: ReturnType<typeof createEditor>,
  before: JSONObject,
): { kind: string; id: string; type: string }[] {
  const prev = new Map<string, string>();
  const index = (json: JSONObject, into: Map<string, string>): void => {
    const attrs = json["attrs"] as { id?: unknown } | undefined;
    if (typeof attrs?.id === "string") into.set(attrs.id, JSON.stringify(json));
    if (Array.isArray(json["content"]))
      for (const c of json["content"] as JSONObject[]) index(c, into);
  };
  index(before, prev);
  const next = new Map<string, string>();
  const after = editor.getJSON({ compact: false });
  index(after, next);
  const typeOf = (s: string): string => String((JSON.parse(s) as { type?: unknown }).type);
  const out: { kind: string; id: string; type: string }[] = [];
  for (const [id, s] of next) {
    const p = prev.get(id);
    if (p === undefined) out.push({ kind: "insert", id, type: typeOf(s) });
    else if (p !== s) out.push({ kind: "update", id, type: typeOf(s) });
  }
  for (const [id, s] of prev) if (!next.has(id)) out.push({ kind: "delete", id, type: typeOf(s) });
  return out;
}
