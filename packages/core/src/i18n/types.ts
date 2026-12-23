import type { en } from "./locales/en.ts";

/** Keys of the built-in English catalogue (typed). */
export type BuiltinMessages = { readonly [K in keyof typeof en]: string };

/** Message catalogue keys; hosts augment it: `interface MessageCatalog { "my.key": string }`. */
export interface MessageCatalog extends BuiltinMessages {}

/** Typed translation key. */
export type MessageKey = keyof MessageCatalog & string;

/** Messages keyed by dotted key (flat). Values may use `{name}` and `{count, plural, one {…} other {…}}`. */
export type MessageTree = Readonly<Record<string, string>>;

/** Text direction. */
export type Dir = "ltr" | "rtl";

/** A locale definition. */
export interface LocaleDefinition {
  readonly id: string;
  readonly dir: Dir;
  readonly messages: MessageTree;
  /** BCP-47 tag used for `Intl` (defaults to `id`). */
  readonly intl?: string;
  /** `beta` until natively reviewed. */
  readonly status?: "stable" | "beta";
}
