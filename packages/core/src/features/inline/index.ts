import { type LazyChunk, lazyChunk } from "../../internal/lazy-marks.ts";
import {
  type CommandProps,
  InputRule,
  KernelNodeBuilder,
  mergeAttributes,
  runCommand,
} from "../../kernel/index.ts";
import { defineFeature, type FeatureDefinition } from "../../registry/types.ts";
import { sanitizeUrl } from "../../schema/url-policy.ts";
import { formatDateValue, isValidDateValue } from "./date-text.ts";
import type { EmojiEntry } from "./emoji-data.ts";

// Its own module: only the `@` menu reads typed dates, and that loads later than the editor.
export { type DateCandidate, parseDateText } from "./date-parse.ts";
export { formatDateValue, isValidDateValue } from "./date-text.ts";
export { EMOJI, type EmojiEntry, emojiByName, emojiLabel, searchEmoji } from "./emoji-data.ts";

/**
 * The emoji catalog's chunk: fetched when a `:` is typed (or a name is inserted), not with the editor (internal;
 * tests load it up front).
 *
 * @example
 * await emojiData.load();
 * @since 1.0.0
 */
export const emojiData: LazyChunk<typeof import("./emoji-data.ts")> = /* @__PURE__ */ lazyChunk(
  () => import("./emoji-data.ts"),
);

/** Mention attributes (`docs/internals/schema.md §4.9`). `label` is a snapshot for SSR/export; the live label comes from a directory. */
export interface MentionAttrs {
  readonly kind: "user" | "page" | "custom";
  readonly targetId: string;
  readonly label: string;
  readonly href: string | null;
}
/** Date attributes. `value` is `YYYY-MM-DD` (all-day) or a UTC ISO datetime. */
export interface DateAttrs {
  readonly value: string;
  readonly end: string | null;
  readonly hasTime: boolean | null;
  readonly reminder: boolean | null;
}
/** Emoji attributes: the canonical shortcode, the glyph and (custom emoji) an image. */
export interface EmojiAttrs {
  readonly name: string;
  readonly char: string | null;
  readonly src: string | null;
}
/** Options of the date feature. */
export interface DateOptions {
  /** Intl calendar for display (`islamic-umalqura`, `persian`, `buddhist`, …); `null` = the locale's default. */
  readonly calendar: string | null;
}
/** Options of the emoji feature. */
export interface EmojiOptions {
  /** Extra / replacement catalogue (the host loads the full Unicode set lazily). */
  readonly catalog: readonly EmojiEntry[] | null;
}

type A = Readonly<Record<string, unknown>>;
const KINDS: readonly string[] = ["user", "page", "custom"];
const HTTP = { schemes: ["https", "http"], allowRelative: true } as const;
const own = (parse: (el: HTMLElement) => unknown) => ({
  default: null,
  rendered: false,
  parseHTML: parse,
});
const text = (v: unknown, max: number): string | null =>
  typeof v === "string" && v !== "" ? v.slice(0, max) : null;
/** `extendNodeSchema` runs for EVERY node type: scope the plain-text hook to the node that owns it. */
const scoped =
  (name: string, text: (node: { attrs: Record<string, unknown> }) => string) =>
  (extension: { name: string }): Record<string, unknown> =>
    extension.name === name ? { muharrirText: text } : {};
const mdEscape = (s: string): string => s.replace(/([[\]\\])/g, "\\$1");

const sanitizeMention = (a: A): Record<string, unknown> => ({
  ...a,
  kind: typeof a["kind"] === "string" && KINDS.includes(a["kind"]) ? a["kind"] : "custom",
  targetId: text(a["targetId"], 128) ?? "",
  label: text(a["label"], 200) ?? "",
  href: sanitizeUrl(typeof a["href"] === "string" ? a["href"].slice(0, 2048) : null, HTTP),
});

/** `@person` / `@page` chips. */
export const mention: FeatureDefinition<"mention"> = /* @__PURE__ */ defineFeature({
  id: "mention",
  group: "inline",
  requires: ["paragraph"],
  nodes: ["mention"],
  agent: {
    description: "An inline mention of a user, page or custom entity.",
    attrs: {
      kind: "user|page|custom",
      targetId: "entity id",
      label: "snapshot of the display name",
      href: "optional link",
    },
  },
  fidelity: [
    { format: "markdown", drops: [] },
    { format: "text", drops: ["targetId", "kind", "href"] },
  ],
  sanitize: { nodes: { mention: sanitizeMention } },
  extensions: () => [
    KernelNodeBuilder.create({
      name: "mention",
      group: "inline",
      inline: true,
      atom: true,
      selectable: true,
      addAttributes() {
        return {
          kind: own((el) => el.getAttribute("data-kind")),
          targetId: own((el) => el.getAttribute("data-target-id")),
          label: own((el) => (el.textContent ?? "").replace(/^@/, "")),
          href: own((el) => el.getAttribute("href")),
        };
      },
      parseHTML: () => [
        { tag: "a.muharrir-mention", priority: 1100 }, // above the link mark rule, which would otherwise take the <a>
        { tag: "span.muharrir-mention" },
      ],
      renderHTML: ({ node, HTMLAttributes }) => {
        const a = node.attrs as Record<string, unknown>; // as-ok: our own attrs
        const href = typeof a["href"] === "string" ? a["href"] : null;
        return [
          href ? "a" : "span",
          mergeAttributes(HTMLAttributes, {
            class: "muharrir-mention",
            "data-kind": String(a["kind"] ?? "custom"),
            "data-target-id": String(a["targetId"] ?? ""),
            ...(href ? { href, rel: "noopener noreferrer nofollow" } : {}),
          }),
          `@${String(a["label"] ?? "")}`,
        ] as never; // as-ok: DOMOutputSpec
      },
      extendNodeSchema: scoped("mention", (node) => `@${String(node.attrs["label"] ?? "")}`),
      addCommands() {
        return {
          insertMention:
            (attrs: { kind: string; targetId: string; label: string; href?: string | null }) =>
            ({ commands }: CommandProps) =>
              commands.insertContent([
                { type: "mention", attrs },
                { type: "text", text: " " },
              ]),
        };
      },
      markdownTokenName: "muharrir-mention",
      renderMarkdown: (node) => {
        const a = (node.attrs ?? {}) as Record<string, unknown>; // as-ok: our own attrs
        const id = encodeURIComponent(String(a["targetId"] ?? ""));
        return `[@${mdEscape(String(a["label"] ?? ""))}](muharrir://${String(a["kind"] ?? "custom")}/${id})`;
      },
    }),
  ],
});

const sanitizeDate = (a: A): Record<string, unknown> => {
  const value = text(a["value"], 64) ?? "";
  const end = text(a["end"], 64);
  return {
    ...a,
    // An invalid value is kept verbatim (no silent loss) and shown as "Invalid date" (EC-DAT-04).
    value,
    end: end && isValidDateValue(end) ? end : null,
    hasTime: typeof a["hasTime"] === "boolean" ? a["hasTime"] : null,
    reminder: typeof a["reminder"] === "boolean" ? a["reminder"] : null,
  };
};

/** Inline date / datetime chips rendered with `Intl` (calendar- and numbering-system aware). */
export const date: FeatureDefinition<"date", DateOptions> = /* @__PURE__ */ defineFeature({
  id: "date",
  group: "inline",
  requires: ["paragraph"],
  nodes: ["date"],
  options: { calendar: null },
  agent: {
    description: "An inline date or datetime.",
    attrs: {
      value: "YYYY-MM-DD or UTC ISO datetime",
      end: "optional end of a range",
      hasTime: "boolean",
      reminder: "boolean",
    },
  },
  fidelity: [{ format: "markdown", drops: ["reminder", "hasTime"] }],
  sanitize: { nodes: { date: sanitizeDate } },
  extensions: (ctx) => {
    const show = (a: Record<string, unknown>): string => {
      const hasTime = a["hasTime"] === true;
      const opts = { locale: ctx.lang, calendar: ctx.options.calendar };
      const start = formatDateValue(String(a["value"] ?? ""), hasTime, opts);
      if (start === null) return ctx.t.t("date.invalid");
      const end = typeof a["end"] === "string" ? formatDateValue(a["end"], hasTime, opts) : null;
      return end ? `${start} – ${end}` : start;
    };
    return [
      KernelNodeBuilder.create({
        name: "date",
        group: "inline",
        inline: true,
        atom: true,
        selectable: true,
        addAttributes() {
          return {
            value: own((el) => el.getAttribute("datetime")),
            end: own((el) => el.getAttribute("data-end")),
            hasTime: own((el) => (el.getAttribute("data-has-time") === "true" ? true : null)),
            reminder: own((el) => (el.getAttribute("data-reminder") === "true" ? true : null)),
          };
        },
        parseHTML: () => [{ tag: "time.muharrir-date" }],
        renderHTML: ({ node, HTMLAttributes }) => {
          const a = node.attrs as Record<string, unknown>; // as-ok: our own attrs
          return [
            "time",
            mergeAttributes(HTMLAttributes, {
              class: "muharrir-date",
              datetime: String(a["value"] ?? ""),
              ...(typeof a["end"] === "string" ? { "data-end": a["end"] } : {}),
              ...(a["hasTime"] === true ? { "data-has-time": "true" } : {}),
              ...(a["reminder"] === true ? { "data-reminder": "true" } : {}),
              ...(isValidDateValue(String(a["value"] ?? "")) ? {} : { "data-invalid": "" }),
            }),
            show(a),
          ] as never; // as-ok: DOMOutputSpec
        },
        extendNodeSchema: scoped("date", (node) => show(node.attrs)),
        addCommands() {
          return {
            insertDate:
              (attrs: { value: string; hasTime?: boolean; end?: string | null }) =>
              ({ commands }: CommandProps) =>
                commands.insertContent([
                  { type: "date", attrs },
                  { type: "text", text: " " },
                ]),
          };
        },
        markdownTokenName: "muharrir-date",
        renderMarkdown: (node) => {
          const a = (node.attrs ?? {}) as Record<string, unknown>; // as-ok: our own attrs
          return typeof a["end"] === "string"
            ? `${String(a["value"])}/${a["end"]}`
            : String(a["value"] ?? "");
        },
      }),
    ];
  },
});

const NAME = /^[a-z0-9_+-]{1,64}$/;
const sanitizeEmoji = (a: A): Record<string, unknown> => ({
  ...a,
  name: typeof a["name"] === "string" && NAME.test(a["name"]) ? a["name"] : "",
  // A glyph is a few code points; anything that looks like markup is dropped.
  char:
    typeof a["char"] === "string" && a["char"].length <= 16 && !/[<>&"']/.test(a["char"])
      ? a["char"]
      : null,
  src: sanitizeUrl(typeof a["src"] === "string" ? a["src"].slice(0, 2048) : null, {
    schemes: ["https"],
    allowRelative: false,
  }),
});

/** Inline emoji (`:smile:`), with optional custom image emoji. */
export const emoji: FeatureDefinition<"emoji", EmojiOptions> = /* @__PURE__ */ defineFeature({
  id: "emoji",
  group: "inline",
  requires: ["paragraph"],
  nodes: ["emoji"],
  options: { catalog: null },
  agent: {
    description: "An inline emoji.",
    attrs: { name: "canonical shortcode", char: "the glyph", src: "custom emoji image URL" },
  },
  fidelity: [{ format: "markdown", drops: ["src"] }],
  sanitize: { nodes: { emoji: sanitizeEmoji } },
  extensions: (ctx) => {
    const lookup = (name: string): EmojiEntry | undefined =>
      (ctx.options.catalog as readonly EmojiEntry[] | null)?.find((x) => x.name === name) ?? // as-ok: EmojiOptions
      emojiData.peek()?.emojiByName(name);
    return [
      KernelNodeBuilder.create({
        name: "emoji",
        group: "inline",
        inline: true,
        atom: true,
        selectable: true,
        addAttributes() {
          return {
            name: own((el) => el.getAttribute("data-name")),
            char: own((el) => (el.querySelector("img") ? null : el.textContent)),
            src: own((el) => el.querySelector("img")?.getAttribute("src") ?? null),
          };
        },
        parseHTML: () => [{ tag: "span.muharrir-emoji" }],
        renderHTML: ({ node, HTMLAttributes }) => {
          const a = node.attrs as Record<string, unknown>; // as-ok: our own attrs
          const name = String(a["name"] ?? "");
          const props = mergeAttributes(HTMLAttributes, {
            class: "muharrir-emoji",
            "data-name": name,
            role: "img",
            "aria-label": name.replace(/_/g, " "),
          });
          return (
            typeof a["src"] === "string"
              ? [
                  "span",
                  props,
                  [
                    "img",
                    { src: a["src"], alt: "", class: "muharrir-emoji__img", loading: "lazy" },
                  ],
                ]
              : ["span", props, typeof a["char"] === "string" ? a["char"] : `:${name}:`]
          ) as never; // as-ok: DOMOutputSpec
        },
        extendNodeSchema: scoped("emoji", (node) =>
          String(node.attrs["char"] ?? `:${String(node.attrs["name"] ?? "")}:`),
        ),
        addCommands() {
          return {
            insertEmoji:
              (name: string) =>
              ({ commands, editor }: CommandProps) => {
                const found = lookup(name);
                if (found)
                  return commands.insertContent({
                    type: "emoji",
                    attrs: { name: found.name, char: found.char },
                  });
                if (emojiData.peek() || !/^[a-z0-9_+-]{1,64}$/.test(name)) return false;
                // The catalog is still on its way (the picker loaded it a moment ago): insert when it is here.
                emojiData.load().then(
                  (m) => {
                    if (m.emojiByName(name) && !editor.isDestroyed)
                      runCommand(editor, "insertEmoji", name);
                  },
                  () => undefined,
                );
                return true;
              },
          };
        },
        addInputRules() {
          // `:name:` → emoji, only for known names (so "10:30:" and "a:b:" stay text).
          return [
            // An opening `:` fetches the catalog, so the closing one finds it.
            new InputRule({
              find: /(?:^|\s):$/,
              handler: () => {
                emojiData.load().catch(() => undefined);
                return null;
              },
            }),
            new InputRule({
              find: /(?:^|\s):([a-z0-9_+-]{2,64}):$/,
              handler: ({ state, range, match }) => {
                const found = lookup(match[1] ?? "");
                if (!found) return null;
                const type = state.schema.nodes["emoji"];
                if (!type) return null;
                const lead = match[0].startsWith(":") ? 0 : 1;
                state.tr.replaceWith(
                  range.from + lead,
                  range.to,
                  type.create({ name: found.name, char: found.char }),
                );
                return undefined;
              },
            }),
          ];
        },
        markdownTokenName: "muharrir-emoji",
        renderMarkdown: (node) => {
          const a = (node.attrs ?? {}) as Record<string, unknown>; // as-ok: our own attrs
          return typeof a["char"] === "string" ? a["char"] : `:${String(a["name"] ?? "")}:`;
        },
      }),
    ];
  },
});
