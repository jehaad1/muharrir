import type { ContentImporters } from "@muharrir/core";
import { createContext, useContext } from "react";

/**
 * Importers for other document formats (`contentType: "blocknote"`) available to every editor below. The
 * `@muharrir/react` entry provides them; the lean and profile entries do not, so they stay out of small bundles.
 */
export const ImportersContext: React.Context<ContentImporters | null> =
  createContext<ContentImporters | null>(null);

/** The importers provided by an ancestor (`null` outside any). */
export function useImporters(): ContentImporters | null {
  return useContext(ImportersContext);
}
