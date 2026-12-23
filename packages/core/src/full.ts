import type { ApplyOptions, Operation } from "./agent/types.ts";
import type { ContentImporters, SchemaOptions } from "./editor/compile.ts";
import { createEditor as createEditorWith } from "./editor/create-editor.ts";
import type { EditorOptions, MuharrirEditor } from "./editor/types.ts";
import { builtinFeatureList } from "./features/index.ts";
import type { HeadlessApplyResult } from "./headless/apply-operations.ts";
import { applyOperations as applyOperationsWith } from "./headless/apply-operations.ts";
import { LOCALES } from "./i18n/index.ts";
import type { LocaleDefinition } from "./i18n/types.ts";
import type { JSONObject } from "./internal/json.ts";
import {
  type ContentEngine,
  createContentEngine as createContentEngineWith,
} from "./io/content-engine.ts";
import { reconcileDocs } from "./io/lossless/reconcile.ts";
import { builtinServices } from "./services.ts";

export { builtinFeatureList };

/** `locale: "ar"` → the built-in definition (the full entries carry every built-in catalogue). */
function withLocale<T extends { readonly locale?: string | LocaleDefinition }>(options: T): T {
  const known = typeof options.locale === "string" ? LOCALES[options.locale] : undefined;
  return known ? { ...options, locale: known } : options;
}

/**
 * The importers the full entries install (see `SchemaOptions.importers`): the Markdown sidecar reconciler. The legacy
 * BlockNote converter is about 1.7 KB gz that almost no host needs, so it is opt-in: `importers: { blocknote:
 * importBlockNote }` (EC-LOD-08). Lean entries install neither.
 */
// module-state-ok: immutable table, never mutated
export const builtinImporters: ContentImporters = { reconcile: reconcileDocs };

/**
 * Create an editor with **every** built-in feature available to the presets. Headless by default (no DOM required);
 * pass `element` to mount a view. Content is migrated, sanitized and repaired before it reaches the engine; problems
 * are reported, never silent.
 *
 * Importing this pulls in all built-in features. For a small footprint (chat box, comment field) use
 * `createEditor` from `@muharrir/core/lean` with a catalogue from `@muharrir/core/profiles`.
 *
 * @example
 * ```ts
 * const editor = createEditor({ preset: "blocks", content });
 * ```
 * @since 1.0.0
 */
export function createEditor(input: EditorOptions = {}): MuharrirEditor {
  return createEditorWith(
    withLocale({
      catalogue: builtinFeatureList,
      importers: builtinImporters,
      services: builtinServices,
      ...input,
    }),
  );
}

/**
 * Create a content engine (parse, convert, validate — no editor) with every built-in feature available.
 * @example
 * ```ts
 * const engine = createContentEngine({ preset: "article" });
 * ```
 * @since 1.0.0
 */
export function createContentEngine(options: SchemaOptions = {}): ContentEngine {
  return createContentEngineWith(
    withLocale({ catalogue: builtinFeatureList, importers: builtinImporters, ...options }),
  );
}

/**
 * Apply agent operations to a document JSON without a DOM (Node, Convex actions, edge functions), with every
 * built-in feature available. The identical executor and validation as the in-editor path.
 * @example
 * ```ts
 * const { json, report } = applyOperations(doc, operations, { preset: "blocks" });
 * ```
 * @since 1.0.0
 */
export function applyOperations(
  doc: JSONObject,
  operations: readonly Operation[],
  schemaOptions: SchemaOptions = {},
  options: ApplyOptions = {},
): HeadlessApplyResult {
  return applyOperationsWith(
    doc,
    operations,
    withLocale({ catalogue: builtinFeatureList, importers: builtinImporters, ...schemaOptions }),
    options,
  );
}
