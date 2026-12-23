import type { AnyFeature } from "../registry/types.ts";
import { blockAttrs } from "./block-attrs/index.ts";
import { blockIds } from "./block-ids/index.ts";
import { doc } from "./doc/index.ts";
import { flags } from "./flags/index.ts";
import { paragraph } from "./paragraph/index.ts";

/** Features that are always part of the schema regardless of preset: the document root, paragraphs, ids, block attributes. */
export const SYSTEM_FEATURE_DEFS: readonly AnyFeature[] = [
  doc,
  paragraph,
  blockIds,
  blockAttrs,
  flags,
] as unknown as readonly AnyFeature[]; // as-ok: option types are erased in the catalogue

/** Ids of {@link SYSTEM_FEATURE_DEFS}. */
export const SYSTEM_FEATURES: readonly string[] = SYSTEM_FEATURE_DEFS.map((f) => f.id);
