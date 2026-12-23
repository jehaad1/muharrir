import { en } from "./locales/en.ts";
import type { LocaleDefinition } from "./types.ts";

/** The English locale: the fallback of every editor and the only catalogue the lean entries carry. */
export const EN_LOCALE: LocaleDefinition = { id: "en", dir: "ltr", messages: en, status: "stable" };
