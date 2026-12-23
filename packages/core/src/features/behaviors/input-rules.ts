import {
  InputRule,
  nodeInputRule,
  type ProseMark,
  type TiptapEditor,
  wrappingInputRule,
} from "../../kernel/index.ts";
import { sanitizeUrl } from "../../schema/url-policy.ts";
import { VARIANT_OF_ALERT } from "../callout/alert.ts";

/** Delimiter after which a closing `_` may complete an emphasis (never mid-word: `snake_case_name`). */
const BOUNDARY = '[\\s.,;:!?)\\]"”’»]';

type Handler = ConstructorParameters<typeof InputRule>[0]["handler"];

/**
 * `_x_` / `__x__` emphasis. Unlike `*x*` it must not fire inside identifiers, so the rule completes only when a
 * boundary character is typed after the closing underscore (EC-INP-06).
 */
function underscoreMark(markName: "italic" | "bold", editor: TiptapEditor): InputRule | null {
  const type = editor.schema.marks[markName];
  if (!type) return null;
  const delim = markName === "bold" ? "__" : "_";
  const body = markName === "bold" ? "(?:(?!__)[^\\n])+?" : "[^_\\n]+?";
  const re = new RegExp(`(?:^|\\s)(${delim}(?!\\s)(${body})(?<!\\s)${delim})(${BOUNDARY})$`);
  return new InputRule({
    find: (text) => {
      const m = re.exec(text);
      const [whole, group = "", inner = "", boundary = ""] = m ?? [];
      if (!m || !whole) return null;
      const lead = whole.length - group.length - boundary.length;
      return { index: m.index + lead, text: group + boundary, data: { inner } };
    },
    handler: ({ state, range, match }) => {
      const inner = String(match.data?.["inner"] ?? "");
      const boundary = match[0].slice(-1);
      const { tr } = state;
      const start = range.from;
      tr.replaceWith(start, range.to, [
        state.schema.text(inner, [type.create()]),
        state.schema.text(boundary),
      ]);
      tr.removeStoredMark(type);
      return undefined;
    },
  });
}

/** `[text](url)` → a link, but only for URLs the link policy allows. */
function markdownLink(editor: TiptapEditor): InputRule | null {
  const type = editor.schema.marks["link"];
  if (!type) return null;
  const re = /\[([^\]\n]+)\]\(([^)\s]+)\)$/;
  return new InputRule({
    find: (text) => {
      const m = re.exec(text);
      return m
        ? { index: m.index, text: m[0], data: { label: m[1] ?? "", url: m[2] ?? "" } }
        : null;
    },
    handler: ({ state, range, match }) => {
      const href = sanitizeUrl(match.data?.["url"]);
      if (!href) return null;
      const label = String(match.data?.["label"] ?? "");
      state.tr.replaceWith(range.from, range.to, state.schema.text(label, [type.create({ href })]));
      state.tr.removeStoredMark(type);
      return undefined;
    },
  });
}

/** `$x$` → inline math, with the currency guard of EC-INP-04 (`$5 and $10` is untouched). */
function inlineMath(editor: TiptapEditor): InputRule | null {
  const type = editor.schema.nodes["mathInline"];
  if (!type) return null;
  const re = /(?:^|\s)\$(?![\s$])((?:\\.|[^$\\\n])+?)(?<!\s)\$$/;
  return new InputRule({
    find: (text) => {
      const m = re.exec(text);
      const latex = m?.[1];
      if (!m || latex === undefined) return null;
      const lead = m[0].length - latex.length - 2;
      return { index: m.index + lead, text: `$${latex}$`, data: { latex } };
    },
    handler: ({ state, range, match }) => {
      state.tr.replaceWith(
        range.from,
        range.to,
        type.create({ latex: String(match.data?.["latex"] ?? "") }),
      );
    },
  });
}

/** Typing `[!NOTE] ` at the start of a lone quote paragraph turns the quote into a callout. */
function calloutFromQuote(editor: TiptapEditor): InputRule | null {
  const callout = editor.schema.nodes["callout"];
  if (!callout) return null;
  return new InputRule({
    find: /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s$/i,
    handler: ({ state, range, match }) => {
      const $from = state.doc.resolve(range.from);
      const depth = $from.depth - 1;
      if (depth < 1 || $from.parent.type.name !== "paragraph") return null;
      const quote = $from.node(depth);
      if (quote.type.name !== "blockquote" || quote.childCount !== 1) return null;
      const variant = VARIANT_OF_ALERT[(match[1] ?? "NOTE").toUpperCase()] ?? "info";
      state.tr.delete(range.from, range.to);
      state.tr.setNodeMarkup($from.before(depth), callout, {
        id: quote.attrs["id"] ?? null,
        variant,
      });
      return undefined;
    },
  });
}

/** `1) ` ordered lists (the engine's list extension handles `1. `). */
function parenOrderedList(editor: TiptapEditor): InputRule | null {
  const type = editor.schema.nodes["orderedList"];
  if (!type) return null;
  return wrappingInputRule({
    find: /^(\d+)\)\s$/,
    type,
    getAttributes: (match) => ({ start: Number(match[1]) }),
    joinPredicate: (match, node) =>
      node.childCount + Number(node.attrs["start"] ?? 1) === Number(match[1]),
  });
}

/** `$$ ` at the start of a block → block equation. */
function mathBlockRule(editor: TiptapEditor): InputRule | null {
  const type = editor.schema.nodes["mathBlock"];
  return type ? nodeInputRule({ find: /^\$\$\s$/, type, getAttributes: { latex: "" } }) : null;
}

// module-state-ok: immutable per-language quote tables, never mutated
const QUOTES: Readonly<Record<string, readonly [string, string, string, string] | null>> = {
  en: ["“", "”", "‘", "’"],
  de: ["„", "“", "‚", "‘"],
  fr: ["« ", " »", "‹ ", " ›"],
  es: ["«", "»", "“", "”"],
  it: ["«", "»", "“", "”"],
  pt: ["“", "”", "‘", "’"],
  nl: ["“", "”", "‘", "’"],
  ru: ["«", "»", "„", "“"],
  sv: ["”", "”", "’", "’"],
  // Scripts with their own punctuation conventions: never insert Latin-style quotes (EC-INP-19).
  ar: null,
  fa: null,
  he: null,
  ur: null,
  ja: null,
  zh: null,
  ko: null,
  th: null,
};

function opensQuote(before: string): boolean {
  return before === "" || /[\s([{—– -]$/.test(before) || /[“‘«„]$/.test(before);
}

/** Locale-aware typography: smart quotes, ©®™, arrows, ellipsis, dashes. Never inside code. */
function typography(locale: string, quotesOnly: boolean): InputRule[] {
  const lang = locale.split("-")[0]?.toLowerCase() ?? "en";
  const quotes = lang in QUOTES ? QUOTES[lang] : QUOTES["en"];
  const replace = (find: RegExp, to: string): InputRule =>
    new InputRule({
      find,
      handler: ({ state, range }) => {
        state.tr.insertText(to, range.from, range.to);
      },
    });
  const rules: InputRule[] = [];
  if (quotes && !QUOTES_DISABLED_FOR.has(lang)) {
    const [dOpen, dClose, sOpen, sClose] = quotes;
    rules.push(
      new InputRule({
        find: /"$/,
        handler: ({ state, range }) => {
          const before = state.doc.textBetween(
            Math.max(0, range.from - 1),
            range.from,
            "\n",
            "\u0000",
          );
          state.tr.insertText(opensQuote(before) ? dOpen : dClose, range.from, range.to);
        },
      }),
      new InputRule({
        find: /'$/,
        handler: ({ state, range }) => {
          const before = state.doc.textBetween(
            Math.max(0, range.from - 1),
            range.from,
            "\n",
            "\u0000",
          );
          // Apostrophes (don't, it's) and closing single quotes share one glyph.
          state.tr.insertText(opensQuote(before) ? sOpen : sClose, range.from, range.to);
        },
      }),
    );
  }
  if (lang !== "ar" && lang !== "fa") {
    rules.push(replace(/\.\.\.$/, "…"));
    if (!quotesOnly) rules.push(replace(/--$/, "—"));
  }
  if (!quotesOnly)
    rules.push(
      replace(/\(c\)$/i, "©"),
      replace(/\(r\)$/i, "®"),
      replace(/\(tm\)$/i, "™"),
      replace(/->$/, "→"),
      replace(/<-$/, "←"),
    );
  return rules;
}
// module-state-ok: immutable
const QUOTES_DISABLED_FOR: ReadonlySet<string> = new Set();

/** All Muharrir input rules whose features are enabled. */
export function muharrirInputRules(
  editor: TiptapEditor,
  enabled: ReadonlySet<string>,
  options: { readonly typography: boolean | "quotes"; readonly locale: string },
): InputRule[] {
  const rules: (InputRule | null)[] = [
    enabled.has("italic") ? underscoreMark("italic", editor) : null,
    enabled.has("bold") ? underscoreMark("bold", editor) : null,
    enabled.has("link") ? markdownLink(editor) : null,
    enabled.has("math") ? inlineMath(editor) : null,
    enabled.has("math") ? mathBlockRule(editor) : null,
    enabled.has("callout") ? calloutFromQuote(editor) : null,
    enabled.has("orderedList") ? parenOrderedList(editor) : null,
  ];
  const out = rules.filter((r): r is InputRule => r !== null);
  if (options.typography) out.push(...typography(options.locale, options.typography === "quotes"));
  return out;
}

export type { Handler, ProseMark };
