import type { JSONObject } from "../internal/json.ts";
import type { MarkAttrsMap, NodeAttrsMap } from "../registry/types.ts";

/** A mark applied to a text run. */
export type MarkJSON = JSONObject;

/** Build a mark: `mark("link", { href })`. Attribute names/types are checked against `MarkAttrsMap`. */
export function mark<K extends string>(
  type: K,
  ...attrs: K extends keyof MarkAttrsMap
    ? [attrs: MarkAttrsMap[K]]
    : [attrs?: Readonly<Record<string, unknown>>]
): MarkJSON {
  const a = attrs[0] as Readonly<Record<string, unknown>> | undefined; // as-ok: tuple element
  return a && Object.keys(a).length > 0 ? { type, attrs: a as never } : { type };
}

/** A text node with optional marks. */
export function text(value: string, ...marks: readonly MarkJSON[]): JSONObject {
  return marks.length > 0
    ? { type: "text", text: value, marks: [...marks] }
    : { type: "text", text: value };
}

/** Any node, with attrs checked against `NodeAttrsMap` for built-in types. */
export function node<K extends string>(
  type: K,
  attrs: K extends keyof NodeAttrsMap
    ? Partial<NodeAttrsMap[K]>
    : Readonly<Record<string, unknown>>,
  ...content: readonly JSONObject[]
): JSONObject {
  const a = attrs as Readonly<Record<string, unknown>>; // as-ok: conditional type erased
  return {
    type,
    ...(Object.keys(a).length > 0 ? { attrs: a as never } : {}),
    ...(content.length > 0 ? { content: [...content] } : {}),
  };
}

/** Document root. */
export function doc(...blocks: readonly JSONObject[]): JSONObject {
  return { type: "doc", content: [...blocks] };
}
/** Paragraph. */
export const p = (...inline: readonly JSONObject[]): JSONObject => node("paragraph", {}, ...inline);
/** Heading. */
export const h = (level: 1 | 2 | 3 | 4 | 5 | 6, ...inline: readonly JSONObject[]): JSONObject =>
  node("heading", { level }, ...inline);
/** Bulleted list from list-item contents (each argument is one item's blocks). */
export const ul = (...items: readonly (readonly JSONObject[])[]): JSONObject =>
  node("bulletList", {}, ...items.map((blocks) => node("listItem", {}, ...blocks)));
/** Numbered list. */
export const ol = (...items: readonly (readonly JSONObject[])[]): JSONObject =>
  node("orderedList", {}, ...items.map((blocks) => node("listItem", {}, ...blocks)));
/** Checklist: `[checked, ...inline]` per item. */
export const tasks = (...items: readonly (readonly [boolean, ...JSONObject[]])[]): JSONObject =>
  node(
    "taskList",
    {},
    ...items.map(([checked, ...inline]) => node("taskItem", { checked }, p(...inline))),
  );
/** Blockquote. */
export const quote = (...blocks: readonly JSONObject[]): JSONObject =>
  node("blockquote", {}, ...blocks);
/** Code block. */
export const code = (language: string | null, source: string): JSONObject =>
  node("codeBlock", { language }, text(source));
/** Callout. */
export const callout = (
  variant: "info" | "success" | "warning" | "danger" | "note" | "tip" | "neutral" | "custom" | null,
  ...blocks: readonly JSONObject[]
): JSONObject => node("callout", { variant }, ...blocks);
/** Toggle: `summary` inline content plus body blocks. */
export const toggle = (
  summary: readonly JSONObject[],
  ...body: readonly JSONObject[]
): JSONObject =>
  node("toggle", {}, node("toggleSummary", {}, ...summary), node("toggleContent", {}, ...body));
/** Columns: each argument is one column's blocks. */
export const columns = (...cols: readonly (readonly JSONObject[])[]): JSONObject =>
  node("columns", {}, ...cols.map((blocks) => node("column", {}, ...blocks)));
/** Page break. */
export const pageBreak = (): JSONObject => node("pageBreak", {});
/** Block equation. */
export const mathBlock = (latex: string): JSONObject => node("mathBlock", { latex });
/** Inline equation. */
export const mathInline = (latex: string): JSONObject => node("mathInline", { latex });
/** Table of contents. */
export const toc = (): JSONObject => node("toc", {});
/** Divider. */
export const hr = (): JSONObject => node("divider", {});
/** Hard break. */
export const br = (): JSONObject => ({ type: "hardBreak" });

/** Marks shortcuts. */
export const marks = {
  bold: (): MarkJSON => mark("bold"),
  italic: (): MarkJSON => mark("italic"),
  underline: (): MarkJSON => mark("underline"),
  strike: (): MarkJSON => mark("strike"),
  code: (): MarkJSON => mark("code"),
  link: (href: string, title: string | null = null): MarkJSON => mark("link", { href, title }),
  highlight: (color: string | null = null): MarkJSON => mark("highlight", { color }),
  textColor: (color: string): MarkJSON => mark("textColor", { color }),
  fontSize: (size: string): MarkJSON => mark("fontSize", { size }),
  fontFamily: (family: string): MarkJSON => mark("fontFamily", { family }),
} as const;
