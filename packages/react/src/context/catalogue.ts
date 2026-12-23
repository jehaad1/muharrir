import type { AnyFeature } from "@muharrir/core";
import { createContext, useContext } from "react";

/**
 * The built-in features available to every editor below it. The `@muharrir/react` entry provides all of them to its
 * components; `@muharrir/react/lean` and `@muharrir/react/profiles` provide only what you pass, so unused features are never
 * bundled. An explicit `catalogue` prop or option always wins.
 */
export const CatalogueContext: React.Context<readonly AnyFeature[] | null> = createContext<
  readonly AnyFeature[] | null
>(null);

/** The catalogue provided by an ancestor (`null` outside any). */
export function useCatalogue(): readonly AnyFeature[] | null {
  return useContext(CatalogueContext);
}
