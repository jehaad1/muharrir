import { EN_LOCALE } from "./en-locale.ts";
import type { LocaleDefinition } from "./types.ts";

/**
 * Resolve a locale definition, or `en` for the id `"en"` and for ids this entry does not carry. Resolving other ids
 * by name (`"ar"`) is the full entries' job (`@muharrir/core`, `@muharrir/react`); the lean entries stay small and take a
 * definition instead.
 */
export function resolveLocale(locale: string | LocaleDefinition | undefined): LocaleDefinition {
  return typeof locale === "object" ? locale : EN_LOCALE;
}
