import type { JSONObject } from "@muharrir/core";

/** A text node. */
export const text = (value: string, marks?: JSONObject[]): JSONObject => ({
  type: "text",
  text: value,
  ...(marks ? { marks } : {}),
});
/** A paragraph from inline nodes. */
export const para = (...inline: JSONObject[]): JSONObject => ({
  type: "paragraph",
  content: inline,
});
/** A document from blocks. */
export const docOf = (...blocks: JSONObject[]): JSONObject => ({ type: "doc", content: blocks });

/** `n` paragraphs `block 0 … block n-1` (perf and scale tests). */
export function blocksDoc(n: number, label = "block"): JSONObject {
  return docOf(...Array.from({ length: n }, (_, i) => para(text(`${label} ${i}`))));
}

/** Mixed-script corpus used by search/IO oracles (Latin, accents, Arabic with tashkeel, Hebrew, CJK, emoji). */
export const MIXED_SCRIPT_TEXT: readonly string[] = [
  "Café CAFÉ cafe",
  "مُحَمَّد محمد أحمد احمد",
  "שָׁלוֹם שלום",
  "中文 搜索 测试",
  "👨‍👩‍👧 family 🇸🇦 flag",
  "ﬁne Straße ΣΊΣΥΦΟΣ",
];

/** Hostile payload corpus: every entry must be neutralized by `normalize`, never throw. */
export const HOSTILE_DOCS: readonly { readonly name: string; readonly doc: unknown }[] = [
  { name: "null", doc: null },
  { name: "array", doc: [] },
  { name: "no content", doc: { type: "doc" } },
  { name: "unknown node", doc: docOf({ type: "script", content: [text("alert(1)")] }) },
  {
    name: "javascript link",
    doc: docOf(para(text("x", [{ type: "link", attrs: { href: "java\tscript:alert(1)" } }]))),
  },
  {
    name: "data link",
    doc: docOf(para(text("x", [{ type: "link", attrs: { href: "data:text/html,<script>" } }]))),
  },
  {
    name: "bad attrs",
    doc: docOf({ type: "heading", attrs: { level: 99, evil: "x" }, content: [text("h")] }),
  },
  { name: "empty text", doc: docOf({ type: "paragraph", content: [{ type: "text", text: "" }] }) },
  { name: "text outside block", doc: { type: "doc", content: [text("loose")] } },
  { name: "nested bomb", doc: nest(200) },
];

function nest(depth: number): JSONObject {
  let node: JSONObject = para(text("deep"));
  for (let i = 0; i < depth; i++) node = { type: "blockquote", content: [node] };
  return docOf(node);
}
