import type { Translator } from "@muharrir/core";
import { arMessages } from "./ar.ts";
import { enMessages } from "./en.ts";

/** Message keys contributed by `@muharrir/database` (merged into core's typed `MessageKey`). */
export type DatabaseMessages = { readonly [K in keyof typeof enMessages]: string };

declare module "@muharrir/core" {
  // Declaration merging: `editor.t.t("database.sort")` type-checks wherever this package is installed.
  interface MessageCatalog extends DatabaseMessages {}
}

/** The package's catalogues by locale id (English is also the fallback for every other locale). */
export const DATABASE_MESSAGES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  en: enMessages,
  ar: arMessages,
};

// module-state-ok: per-translator registration marker; a WeakSet never keeps an editor alive
const registered = new WeakSet<Translator>();

/**
 * Make the database messages available on an editor's translator (idempotent, cheap). The views call it before they
 * translate anything, so hosts never have to; they only need to add a locale: `editor.t.extend({ fr: {...} })`.
 *
 * @since 1.0.0
 */
export function ensureDatabaseMessages(t: Translator): void {
  if (registered.has(t)) return;
  registered.add(t);
  t.extend(DATABASE_MESSAGES);
}
