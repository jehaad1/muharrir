// The full entry: everything in `api.ts` plus the creators that know every built-in feature.
// `@muharrir/core/lean` has the same API without the catalogue, for small footprints.
export * from "./api.ts";
export {
  applyOperations,
  builtinFeatureList,
  builtinImporters,
  createContentEngine,
  createEditor,
} from "./full.ts";
