import type { Dir, LocaleDefinition, MessageKey } from "./types.ts";

/** Parameters for message interpolation. */
export type MessageParams = Readonly<Record<string, string | number>>;

/** Digits numbers are written in: Latin (0-9) or Arabic-Indic (٠-٩). */
export type NumberDigits = "latn" | "arab";

/** Resolved translator for one locale. */
export interface Translator {
  readonly locale: string;
  readonly dir: Dir;
  /** Translate a typed key; falls back to the fallback locale, then to the key itself. */
  t(key: MessageKey, params?: MessageParams): string;
  /** Translate an arbitrary (possibly feature-contributed) key. */
  tx(key: string, params?: MessageParams): string;
  has(key: string): boolean;
  /** Write a number with the locale's grouping (4,800 or ٤٬٨٠٠) in the digits chosen by {@link Translator.setDigits}. */
  number(n: number): string;
  /**
   * Choose the digits numbers are written in, here and in every `#` of a plural message (`undefined`: the locale's own).
   * Display only; a host's numeral setting (`<Editor numerals>`) sets it.
   */
  setDigits(digits: NumberDigits | undefined): void;
  /**
   * Add message catalogues (locale id → messages) contributed by an optional package, e.g. `@muharrir/database`. Idempotent;
   * never overrides the core catalogue; the catalogue of the fallback locale (`en`) is used when the active locale has none.
   */
  extend(catalogues: Readonly<Record<string, Readonly<Record<string, string>>>>): void;
}

/** Find the end of a balanced `{…}` group starting at `start`. */
function matchBrace(src: string, start: number): number {
  let depth = 0;
  for (let i = start; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}" && --depth === 0) return i;
  }
  return -1;
}

function formatPlural(
  body: string,
  count: number,
  rules: Intl.PluralRules,
  params: MessageParams,
  nf: Intl.NumberFormat,
): string {
  const options = new Map<string, string>();
  let i = 0;
  while (i < body.length) {
    while (i < body.length && /\s/.test(body[i] ?? "")) i++;
    let sel = "";
    while (i < body.length && body[i] !== "{" && !/\s/.test(body[i] ?? "")) sel += body[i++];
    while (i < body.length && /\s/.test(body[i] ?? "")) i++;
    if (body[i] !== "{") break;
    const end = matchBrace(body, i);
    if (end < 0) break;
    options.set(sel, body.slice(i + 1, end));
    i = end + 1;
  }
  const chosen =
    options.get(`=${count}`) ?? options.get(rules.select(count)) ?? options.get("other") ?? "";
  return interpolate(chosen.replaceAll("#", nf.format(count)), params, rules, nf);
}

function interpolate(
  template: string,
  params: MessageParams,
  rules: Intl.PluralRules,
  nf: Intl.NumberFormat,
): string {
  let out = "";
  let i = 0;
  while (i < template.length) {
    const ch = template[i];
    if (ch !== "{") {
      out += ch;
      i++;
      continue;
    }
    const end = matchBrace(template, i);
    if (end < 0) {
      out += template.slice(i);
      break;
    }
    const inner = template.slice(i + 1, end);
    const m = /^\s*(\w+)\s*(?:,\s*plural\s*,\s*([\s\S]*))?$/.exec(inner);
    if (m) {
      const name = m[1] ?? "";
      const value = params[name];
      if (m[2] !== undefined) out += formatPlural(m[2], Number(value ?? 0), rules, params, nf);
      else out += value === undefined ? `{${name}}` : String(value);
    } else out += `{${inner}}`;
    i = end + 1;
  }
  return out;
}

/** A number format for `tag` written in `digits` (the tag's own digits when unset or unknown). */
function numberFormat(tag: string, digits: NumberDigits | undefined): Intl.NumberFormat {
  try {
    const base = new Intl.Locale(tag);
    return new Intl.NumberFormat(
      digits ? new Intl.Locale(base, { numberingSystem: digits }).toString() : tag,
    );
  } catch {
    return new Intl.NumberFormat("en");
  }
}

/**
 * Create a translator; `extra` messages (from features) are merged over the locale's own.
 * @example
 * ```tsx
 * import { createTranslator, LOCALES } from "@muharrir/core";
 *
 * createTranslator(LOCALES.ar).t("mark.bold");
 * ```
 */
export function createTranslator(
  locale: LocaleDefinition,
  fallback?: LocaleDefinition,
  extra?: Readonly<Record<string, string>>,
): Translator {
  const intl = locale.intl ?? locale.id;
  let rules: Intl.PluralRules;
  try {
    rules = new Intl.PluralRules(intl);
  } catch {
    rules = new Intl.PluralRules("en");
  }
  // Catalogues registered by optional packages (`extend`): per translator, so two editors never share them.
  const added: Record<string, Readonly<Record<string, string>>> = {};
  const lookup = (key: string): string | undefined =>
    extra?.[key] ??
    locale.messages[key] ??
    added[locale.id]?.[key] ??
    fallback?.messages[key] ??
    (fallback ? added[fallback.id]?.[key] : undefined);
  let digits: NumberDigits | undefined;
  let nf = numberFormat(intl, digits);
  const tx = (key: string, params: MessageParams = {}): string => {
    const template = lookup(key);
    return template === undefined ? key : interpolate(template, params, rules, nf);
  };
  return {
    locale: locale.id,
    dir: locale.dir,
    t: (key, params) => tx(key, params),
    tx,
    has: (key) => lookup(key) !== undefined,
    number: (n) => nf.format(n),
    setDigits: (next) => {
      if (next === digits) return;
      digits = next;
      nf = numberFormat(intl, digits);
    },
    extend: (catalogues) => {
      for (const [id, tree] of Object.entries(catalogues)) added[id] = { ...added[id], ...tree };
    },
  };
}
