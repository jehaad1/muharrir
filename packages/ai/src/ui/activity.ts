import type { MuharrirEditor } from "@muharrir/core";
import type { AgentEvent } from "../agent.ts";
import type { AgentTool } from "../tools.ts";

/** One line of the activity list. */
export interface Activity {
  readonly id: string;
  readonly text: string;
  readonly failed: boolean;
}

const short = (value: unknown): string => {
  const text = String(value ?? "").trim();
  return text.length > 40 ? `${text.slice(0, 39)}…` : text;
};
const many = (value: unknown): number => (Array.isArray(value) ? value.length : 1);

/** What a tool call does, in the reader's words. A host's own tool says it with its `label`, else with its name. */
function stepText(
  editor: MuharrirEditor,
  tools: readonly AgentTool[],
  name: string,
  raw: unknown,
): string {
  const { t } = editor.t;
  const args = (raw ?? {}) as Readonly<Record<string, unknown>>; // as-ok: JSON from the model, read defensively
  switch (name) {
    case "get_outline":
    case "read_document":
    case "read_blocks":
      return t("ai.log.read");
    case "search_document":
      return t("ai.log.search", { query: short(args["query"]) });
    case "insert_blocks": {
      const { markdown, blocks } = args;
      const count =
        typeof markdown === "string"
          ? editor.agent.parseMarkdown(markdown).length
          : many(blocks ?? null);
      return t("ai.log.insert", { count });
    }
    case "update_block":
      return t("ai.log.update");
    case "replace_text":
      return t("ai.log.replace", { find: short(args["find"]) });
    case "delete_blocks":
      return t("ai.log.delete", { count: many(args["ids"]) });
    case "move_blocks":
      return t("ai.log.move", { count: many(args["ids"]) });
    case "turn_into":
      return t("ai.log.turn", { count: many(args["ids"]) });
    case "add_comment":
      return t("ai.log.comment");
    default:
      return tools.find((x) => x.name === name)?.label ?? name.replaceAll("_", " ");
  }
}

/** The run so far as a list of steps; a step that failed says so (the reason is for the model, not for the reader). */
export function activityOf(
  editor: MuharrirEditor,
  tools: readonly AgentTool[],
  log: readonly AgentEvent[],
): readonly Activity[] {
  const { t } = editor.t;
  const steps: Activity[] = [];
  for (const e of log) {
    if (e.type === "tool_call")
      steps.push({ id: e.id, text: stepText(editor, tools, e.name, e.args), failed: false });
    else if (e.type === "tool_result" && !e.result.ok) {
      const at = steps.findLastIndex((s) => s.id === e.id);
      const step = steps[at];
      if (!step) continue;
      const refused = /^E_(POLICY|CONFIRMATION_REQUIRED|LIMIT)$/.test(e.result.error.code);
      steps[at] = {
        ...step,
        failed: true,
        text: t(refused ? "ai.log.refused" : "ai.log.failed", { step: step.text }),
      };
    }
  }
  return steps;
}
