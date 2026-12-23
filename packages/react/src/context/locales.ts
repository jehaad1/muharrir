import type { LocaleDefinition } from "@muharrir/core";
import { createContext, useContext } from "react";

/**
 * Locale catalogues by id (`locale: "ar"`) available to every editor below. The `@muharrir/react` entry provides all the
 * built-in ones; the lean and profile entries carry only English, so a profile host that wants Arabic passes a
 * definition (`locale={LOCALES.ar}`) or wraps the tree in this provider.
 */
export const LocalesContext: React.Context<Readonly<Record<string, LocaleDefinition>> | null> =
  createContext<Readonly<Record<string, LocaleDefinition>> | null>(null);

/** The locale table provided by an ancestor (`null` outside any). */
export function useLocales(): Readonly<Record<string, LocaleDefinition>> | null {
  return useContext(LocalesContext);
}
