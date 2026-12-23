import type { JSONContent } from "../../kernel/index.ts";

const MENTION = /^muharrir:\/\/(user|page|custom)\/([^/?#]{1,300})$/;

/**
 * `[@Ada](muharrir://user/42)` → a `mention` node (the lossless Markdown spelling, `docs/internals/schema.md §4.9`). The `muharrir:` link
 * would be dropped by the URL policy, so the conversion happens before normalization. Other links are untouched.
 */
export function mentionFromLink(node: JSONContent): JSONContent {
  const link = node.marks?.find((m) => m.type === "link");
  const href = typeof link?.attrs?.["href"] === "string" ? link.attrs["href"] : null;
  const m = href ? MENTION.exec(href) : null;
  if (!m || typeof node.text !== "string" || !node.text.startsWith("@")) return node;
  let targetId = m[2] ?? "";
  try {
    targetId = decodeURIComponent(targetId);
  } catch {
    /* keep the raw id */
  }
  return { type: "mention", attrs: { kind: m[1], targetId, label: node.text.slice(1) } };
}
