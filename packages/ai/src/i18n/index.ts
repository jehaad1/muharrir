import type { Translator } from "@muharrir/core";
import { arMessages } from "./ar.ts";
import { enMessages } from "./en.ts";

/** Message keys contributed by `@muharrir/ai` (merged into core's typed `MessageKey`). */
export type AIMessages = { readonly [K in keyof typeof enMessages]: string };

declare module "@muharrir/core" {
  // Declaration merging: `editor.t.t("ai.log.read")` type-checks wherever this package is installed.
  interface MessageCatalog extends AIMessages {}
}

/** The package's catalogues by locale id (English is also the fallback for every other locale). */
export const AI_MESSAGES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  en: enMessages,
  ar: arMessages,
};

// module-state-ok: per-translator registration marker; a WeakSet never keeps an editor alive
const registered = new WeakSet<Translator>();

/**
 * Make the messages of the AI panels available on an editor's translator (idempotent, cheap). The panels call it
 * themselves; a host only adds a locale: `editor.t.extend({ fr: { "ai.log.read": "…" } })`.
 *
 * @since 1.0.0
 */
export function ensureAIMessages(t: Translator): void {
  if (registered.has(t)) return;
  registered.add(t);
  t.extend(AI_MESSAGES);
}
