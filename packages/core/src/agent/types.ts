import type { BlockInput, Position } from "../editor/types.ts";
import type { BlockId } from "../ids/generate.ts";
import type { JSONObject } from "../internal/json.ts";
import type { SortOptions } from "../sorting/sort.ts";

/** Structured edit commands for agents and automations (`docs/internals/ai.md §A.7`). */
export type Operation =
  | {
      readonly op: "insert_blocks";
      readonly position: Position;
      readonly blocks?: readonly BlockInput[];
      readonly markdown?: string;
    }
  | {
      readonly op: "update_block";
      readonly id: BlockId;
      readonly attrs?: Readonly<Record<string, unknown>>;
      readonly text?: string;
      readonly content?: readonly JSONObject[];
      readonly markdown?: string;
      /** Optimistic concurrency: fails with `E_STALE` when the block changed since it was read. */
      readonly baseHash?: string;
    }
  | { readonly op: "delete_blocks"; readonly ids: readonly BlockId[] }
  | { readonly op: "move_blocks"; readonly ids: readonly BlockId[]; readonly to: Position }
  | {
      readonly op: "turn_into";
      readonly ids: readonly BlockId[];
      readonly type: string;
      readonly attrs?: Readonly<Record<string, unknown>>;
    }
  | { readonly op: "sort_blocks"; readonly parent: BlockId | "doc"; readonly options?: SortOptions }
  | {
      readonly op: "replace_text";
      readonly find: string;
      readonly replace: string;
      readonly scope?: BlockId;
      readonly all?: boolean;
      readonly regex?: boolean;
      readonly caseSensitive?: boolean;
    };

/** Operation names. */
export type OperationName = Operation["op"];

/** A failed operation (errors are data for the model, never thrown across the agent loop). */
export interface OperationError {
  readonly index: number;
  readonly op: string;
  readonly code:
    | "E_NOT_FOUND"
    | "E_STALE"
    | "E_INVALID_ARGUMENT"
    | "E_POLICY"
    | "E_UNSUPPORTED"
    | "E_LIMIT";
  readonly message: string;
}

/** Outcome of applying operations. */
export interface ApplyReport {
  /** Operations that were applied (in order). */
  readonly applied: number;
  readonly errors: readonly OperationError[];
  /** Ids of blocks created by `insert_blocks` / `duplicate`. */
  readonly created: readonly BlockId[];
  /** Replacements made by `replace_text`. */
  readonly replaced: number;
  /** `false` when atomic and an error rolled everything back. */
  readonly committed: boolean;
}

/** Options for applying operations. */
export interface ApplyOptions {
  /** All-or-nothing (default true). `false` applies what it can and reports the rest. */
  readonly atomic?: boolean;
  /**
   * `new` (default): its own undo step. `join`: merge into the previous undo step — an agent run applies several
   * tool calls over minutes and must still be ONE Ctrl+Z (the first call uses `new`, the rest `join`).
   */
  readonly history?: "new" | "join";
}

/** One top-level block as a model reads it. */
export interface SerializedBlock {
  readonly id: BlockId;
  readonly type: string;
  /** Portable Markdown of the block (nested content included). */
  readonly markdown: string;
  readonly hash: string;
  /** Document positions of the block (`from` = start, `to` = end), to relate it to the selection. */
  readonly from: number;
  readonly to: number;
}

/** One enabled feature as described to a model. */
export interface ManifestFeature {
  readonly id: string;
  readonly group: string;
  readonly description: string | null;
  readonly nodes: readonly string[];
  readonly marks: readonly string[];
  readonly attrs: Readonly<Record<string, string>>;
  readonly shortcuts: readonly string[];
}

/** Machine-readable description of what THIS editor supports (generated, so it cannot drift). */
export interface EditorManifest {
  readonly name: "muharrir";
  readonly schemaVersion: number;
  readonly preset: string | null;
  readonly features: readonly ManifestFeature[];
  readonly nodes: readonly {
    readonly name: string;
    readonly group: string | null;
    readonly content: string | null;
    readonly attrs: Readonly<Record<string, unknown>>;
  }[];
  readonly marks: readonly {
    readonly name: string;
    readonly attrs: Readonly<Record<string, unknown>>;
  }[];
  readonly operations: readonly OperationName[];
  readonly limits: { readonly maxBlocks: number; readonly maxDepth: number };
}
