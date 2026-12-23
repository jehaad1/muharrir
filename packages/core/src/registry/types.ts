import type { DatabaseRegistry } from "../features/database/registry.ts";
import type { IslandRegistry } from "../features/island/registry.ts";
import type { UploadBridge } from "../features/media/bridge.ts";
import type { Translator } from "../i18n/translator.ts";
import type { MessageTree } from "../i18n/types.ts";
import type { Logger } from "../internal/env.ts";
import type { KernelExtension } from "../kernel/index.ts";
import type { BuiltinFeatureOptions, BuiltinMarkAttrs, BuiltinNodeAttrs } from "./builtin-map.ts";
import type { EditorServices } from "./services.ts";

/**
 * Typed registries (module augmentation): each feature declares its options here, e.g.
 * `declare module "@muharrir/core" { interface FeatureOptionsMap { heading: HeadingOptions } }`.
 */
export interface FeatureOptionsMap extends BuiltinFeatureOptions {}
/** Node attribute shapes by node name (augmented by features). */
export interface NodeAttrsMap extends BuiltinNodeAttrs {}
/** Mark attribute shapes by mark name (augmented by features). */
export interface MarkAttrsMap extends BuiltinMarkAttrs {}

/** Ids of the built-in (typed) features. */
export type FeatureId = keyof FeatureOptionsMap & string;

/** `false` = off · `true` = defaults · object = options. */
export type FeatureToggle<K extends FeatureId> = boolean | Partial<FeatureOptionsMap[K]>;
/** Typed per-feature configuration. */
export type FeaturesConfig = { [K in FeatureId]?: FeatureToggle<K> };

/** Functional grouping used by presets, docs and the manifest. */
export type FeatureGroup =
  | "system"
  | "structure"
  | "text"
  | "list"
  | "mark"
  | "media"
  | "table"
  | "inline"
  | "behavior"
  | "collab"
  | "ai";

/** Which block-attribute keys a block type carries (see `docs/internals/schema.md §3.1`). */
export type BlockAttrKey =
  | "id"
  | "dir"
  | "textAlign"
  | "textColor"
  | "backgroundColor"
  | "indent"
  | "lineHeight"
  | "locked"
  | "lang";

/** Environment capabilities; `core` never reads `window`/`document` directly. */
export interface Env {
  /** A DOM `Document`, when available (browser, jsdom, happy-dom). */
  readonly document: Document | null;
  readonly platform: "web" | "node" | "native-webview";
  readonly isMac: boolean;
}

/** Everything a feature receives when building its engine extensions. */
export interface FeatureContext<O extends object> {
  readonly options: Readonly<O>;
  readonly env: Env;
  readonly logger: Logger;
  /** Names of all resolved block node types that declared `blockAttrs`, with their key sets. */
  readonly blockTypes: ReadonlyMap<string, readonly BlockAttrKey[]>;
  /** Names of every resolved feature id (for conditional behavior). */
  readonly enabled: ReadonlySet<string>;
  /** Translator for the editor locale (resolves lazily, so feature messages are visible). */
  readonly t: Translator;
  /** The requested language tag (BCP-47, e.g. `fr-CA`), even when no message catalogue exists for it. */
  readonly lang: string;
  /** Generates a fresh {@link import("../ids/generate.ts").BlockId}. */
  readonly newId: () => string;
  /** Per-editor registry of mounted islands (embedded editors), filled by the island node view. */
  readonly islands: IslandRegistry;
  /** Per-editor registry of mounted database blocks (filled by the database node view). */
  readonly databases: DatabaseRegistry;
  /** Per-editor link between media placeholders and the upload manager. */
  readonly uploads: UploadBridge;
  /** Engine services this feature can contribute (`editor.uploads`, `editor.embeds`), so other profiles do not carry them. */
  readonly services: EditorServices;
}

/** What a feature can tell about the current selection (`editor.selection.table()` / `.media()`); absent without the feature. */
export interface SelectionContexts {
  readonly table?: (
    state: import("../kernel/index.ts").EditorState,
  ) => import("../features/table/context.ts").TableContext | null;
  readonly media?: (
    state: import("../kernel/index.ts").EditorState,
  ) => import("../features/media/context.ts").MediaContext | null;
}

/** Machine-readable description of a feature for LLM tools (`docs/internals/ai.md`). */
export interface AgentDescriptor {
  readonly description: string;
  /** Attribute name → human/LLM readable type description. */
  readonly attrs?: Readonly<Record<string, string>>;
}

/** Lossy-format notes surfaced by the Fidelity Report framework. */
export interface FidelityNote {
  readonly format: "markdown" | "html" | "text";
  /** Attribute names (or `*`) that this format cannot carry. */
  readonly drops: readonly string[];
}

/** A key binding contributed by a feature (resolved by the key-resolution chain). */
export interface KeymapSpec {
  readonly keys: readonly string[];
  readonly description: string;
  readonly command: string;
  /** Resolution stage: 3 modal context, 4 feature keymap, 5 atom/gap/block selection, 6 global (default 6). */
  readonly stage?: 3 | 4 | 5 | 6;
  /** Node-type names in which the binding applies (empty/absent = everywhere). */
  readonly contexts?: readonly string[];
}

/** A node-attribute sanitizer: return the cleaned attributes. */
export type NodeAttrSanitizer = (
  attrs: Readonly<Record<string, unknown>>,
) => Record<string, unknown>;
/** A mark-attribute sanitizer: return cleaned attributes, or `null` to drop the mark. */
export type MarkAttrSanitizer = (
  attrs: Readonly<Record<string, unknown>>,
) => Record<string, unknown> | null;
/** Sanitizers contributed by a feature. */
export interface AttrSanitizers {
  readonly nodes?: Readonly<Record<string, NodeAttrSanitizer>>;
  readonly marks?: Readonly<Record<string, MarkAttrSanitizer>>;
}

/** Sanitizers that depend on the feature's resolved options (method syntax keeps option types bivariant). */
export type SanitizerFactory<O extends object> = {
  bivarianceHack(ctx: FeatureContext<O>): AttrSanitizers;
}["bivarianceHack"];

/** The unit of composition. */
export interface FeatureDefinition<
  Id extends string = string,
  O extends object = Record<string, never>,
> {
  readonly id: Id;
  readonly group: FeatureGroup;
  readonly requires?: readonly string[];
  readonly conflicts?: readonly string[];
  /** Default options. */
  readonly options?: O;
  /** Block node names this feature adds that carry block attrs (ids, dir, …). */
  readonly blockAttrs?: {
    readonly types: readonly string[];
    readonly keys: readonly BlockAttrKey[];
  };
  readonly nodes?: readonly string[];
  readonly marks?: readonly string[];
  extensions(ctx: FeatureContext<O>): readonly KernelExtension[];
  readonly keymap?: Readonly<Record<string, KeymapSpec>>;
  readonly messages?: Readonly<Record<string, MessageTree>>;
  readonly agent?: AgentDescriptor;
  /** Attribute sanitizers applied to untrusted content (JSON/HTML/Markdown) before it reaches the schema. */
  readonly sanitize?: AttrSanitizers | SanitizerFactory<O>;
  readonly fidelity?: readonly FidelityNote[];
  /** Selection-derived contexts this feature provides to the engine (kept out of the engine so lean builds omit them). */
  readonly selectionContexts?: SelectionContexts;
}

/** Any feature (erases the option type for collections). */
export type AnyFeature = FeatureDefinition<string, object>;

/**
 * Declare a feature; keeps the literal id/option types.
 * @example
 * ```tsx
 * import { defineFeature } from "@muharrir/core";
 *
 * // The smallest feature. Blocks, marks, menus and shortcuts are added to it (docs/recipes/customize.md).
 * export const reviewMode = defineFeature({
 *   id: "reviewMode",
 *   group: "behavior",
 *   extensions: () => [],
 * });
 * ```
 */
export function defineFeature<const Id extends string, O extends object = Record<string, never>>(
  definition: FeatureDefinition<Id, O>,
): FeatureDefinition<Id, O> {
  return definition;
}

/** A named set of features with option overrides. */
export interface PresetDefinition {
  readonly id: string;
  readonly description: string;
  readonly features: readonly (string | readonly [string, object])[];
}
