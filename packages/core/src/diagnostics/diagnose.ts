import { isBlockId } from "../ids/generate.ts";
import type { ProseNode } from "../kernel/index.ts";
import type { Limits } from "../schema/limits.ts";

/** One invariant violation. */
export interface DiagnoseIssue {
  readonly severity: "warn" | "error";
  /** Invariant: `I3` validity, `I2` atomicity, … */
  readonly invariant: "I3" | "I6" | "I7";
  readonly code: string;
  readonly message: string;
  readonly where?: string;
}

/** Typed `diagnose()` report. */
export interface DiagnoseReport {
  readonly ok: boolean;
  readonly issues: readonly DiagnoseIssue[];
  readonly stats: {
    readonly blocks: number;
    readonly textBlocks: number;
    readonly docSize: number;
  };
}

/** Inputs for the checks. */
export interface DiagnoseInput {
  readonly doc: ProseNode;
  readonly limits: Limits;
  readonly features: ReadonlySet<string>;
  readonly openCircuits?: readonly string[];
}

const MAX_REPORTED = 50;

/** Run the invariant checks (schema validity, id uniqueness, limits, feature consistency). O(n). */
export function diagnose(input: DiagnoseInput): DiagnoseReport {
  const issues: DiagnoseIssue[] = [];
  const add = (issue: DiagnoseIssue): void => {
    if (issues.length < MAX_REPORTED) issues.push(issue);
  };
  const { doc } = input;
  try {
    doc.check();
  } catch (error) {
    add({
      severity: "error",
      invariant: "I3",
      code: "schema-invalid",
      message: `Document violates the schema: ${String(error)}`,
    });
  }
  const seen = new Map<string, number>();
  let blocks = 0;
  let textBlocks = 0;
  doc.descendants((node, pos) => {
    if (node.isBlock) blocks++;
    if (node.isTextblock) textBlocks++;
    if (node.type.spec.attrs && "id" in node.type.spec.attrs) {
      const id = node.attrs["id"];
      if (typeof id !== "string" || !isBlockId(id)) {
        add({
          severity: "error",
          invariant: "I3",
          code: "id-missing",
          message: `Block "${node.type.name}" has no valid id.`,
          where: String(pos),
        });
      } else {
        const first = seen.get(id);
        if (first === undefined) seen.set(id, pos);
        else
          add({
            severity: "error",
            invariant: "I3",
            code: "id-duplicate",
            message: `Duplicate block id ${id}.`,
            where: `${first},${pos}`,
          });
      }
    }
    return true;
  });
  if (blocks > input.limits.maxBlocks) {
    add({
      severity: "warn",
      invariant: "I3",
      code: "limit-blocks",
      message: `Document has ${blocks} blocks (limit ${input.limits.maxBlocks}).`,
    });
  }
  if (input.features.has("history") && input.features.has("collabUndo")) {
    add({
      severity: "error",
      invariant: "I3",
      code: "history-collab",
      message:
        "ProseMirror history and collaborative undo are both active; they silently conflict.",
    });
  }
  for (const name of input.openCircuits ?? []) {
    add({
      severity: "warn",
      invariant: "I6",
      code: "circuit-open",
      message: `Feature "${name}" was disabled for this session after repeated failures.`,
    });
  }
  return {
    ok: issues.every((i) => i.severity !== "error"),
    issues,
    stats: { blocks, textBlocks, docSize: doc.content.size },
  };
}
