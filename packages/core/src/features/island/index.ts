import type { JSONObject } from "../../internal/json.ts";
import type { FeatureDefinition } from "../../registry/types.ts";
import type { BlockAttrs } from "../../schema/attrs.ts";
import { nestedFeature } from "./define.ts";

export { defineNestedEditorBlock, type NestedEditorBlockSpec } from "./define.ts";
export {
  createIslandRegistry,
  type IslandHost,
  type IslandRegistry,
  type NestedBlockConfig,
  type NestedLazy,
  type NestedStorage,
} from "./registry.ts";
export type {
  NestedDocument,
  NestedDocumentStore,
  NestedDocumentSummary,
  NestedStoreOptions,
} from "./store.ts";

/** Options of the island feature. */
export interface IslandOptions {
  /** Maximum island nesting (an island inside an island inside…): default 2, hard max 4 (`docs/internals/nested-editors.md §2`). */
  readonly maxDepth: number;
}

/** Island node attributes. */
export interface IslandStoredAttrs extends Pick<BlockAttrs, "id"> {
  readonly doc: JSONObject | null;
  readonly docId?: string | null;
  readonly title?: string | null;
  readonly preview?: string | null;
  readonly preset: string;
  readonly label: string | null;
}

/**
 * An embedded editor with its own features, history and (optionally) preset: a block atom whose child document is
 * stored in its `doc` attribute (`docs/internals/nested-editors.md` model B). The UI layer mounts the child editor into the host element of the
 * node view (`editor.islands`); static exports carry the JSON in `data-doc` and a text preview. Custom blocks of the
 * same kind (other names, reference storage) come from `defineNestedEditorBlock`.
 */
export const island: FeatureDefinition<"island", IslandOptions> = /* @__PURE__ */ nestedFeature({
  id: "island",
  storage: { kind: "attr" },
  editor: { preset: "comment" },
}) as FeatureDefinition<"island", IslandOptions>; // as-ok: the builder returns the same shape for any id
