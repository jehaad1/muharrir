import type { ApplyOptions, Operation } from "./agent/types.ts";
import type { SchemaOptions } from "./editor/compile.ts";
import { createEditor as createEditorWith } from "./editor/create-editor.ts";
import type { EditorOptions, MuharrirEditor } from "./editor/types.ts";
import type { HeadlessApplyResult } from "./headless/apply-operations.ts";
import { applyOperations as applyOperationsWith } from "./headless/apply-operations.ts";
import type { JSONObject } from "./internal/json.ts";
import {
  type ContentEngine,
  createContentEngine as createContentEngineWith,
} from "./io/content-engine.ts";
import type { AnyFeature } from "./registry/types.ts";

// The lean entry: the same API as `@muharrir/core`, but the creators take their feature catalogue from the caller, so the
// bundle contains only the features you import (see `@muharrir/core/profiles` for ready-made catalogues).
export * from "./api.ts";

/** Options that name the features a lean editor may use. */
export interface LeanSchemaOptions extends SchemaOptions {
  /** The features available to the preset (and to `features: { id: true }`). */
  readonly catalogue: readonly AnyFeature[];
}
/** {@link EditorOptions} with the required catalogue. */
export interface LeanEditorOptions extends EditorOptions {
  readonly catalogue: readonly AnyFeature[];
}

/**
 * Create an editor with exactly the features of `catalogue`. A preset that names a feature outside the catalogue
 * fails fast with `E_FEATURE` ("Unknown feature …").
 * @example
 * ```ts
 * import { chat } from "@muharrir/core/profiles";
 * const editor = createEditor({ ...chat, content });
 * ```
 * @since 1.0.0
 */
export function createEditor(input: LeanEditorOptions): MuharrirEditor {
  return createEditorWith(input);
}

/**
 * Create a content engine with exactly the features of `catalogue`.
 * @example
 * ```ts
 * const engine = createContentEngine({ ...comment });
 * ```
 * @since 1.0.0
 */
export function createContentEngine(options: LeanSchemaOptions): ContentEngine {
  return createContentEngineWith(options);
}

/**
 * Headless agent operations with exactly the features of `schemaOptions.catalogue`.
 * @example
 * ```ts
 * applyOperations(doc, ops, { ...article });
 * ```
 * @since 1.0.0
 */
export function applyOperations(
  doc: JSONObject,
  operations: readonly Operation[],
  schemaOptions: LeanSchemaOptions,
  options: ApplyOptions = {},
): HeadlessApplyResult {
  return applyOperationsWith(doc, operations, schemaOptions, options);
}
