import type { JSONObject, JSONValue } from "../internal/json.ts";

/**
 * Stand-in for a space at the edge of inline code while Markdown is rendered. NUL can never be document text (the load
 * pipeline rejects it, `schema/text-chars.ts`), so it cannot collide with content.
 */
export const CODE_EDGE_SPACE = "\u0000";

const hasCode = (marks: unknown): boolean =>
  Array.isArray(marks) && marks.some((m) => (m as { type?: unknown } | null)?.type === "code");

/**
 * The Markdown renderer hoists whitespace out of every mark (`**bold **` is invalid), which is right for emphasis and
 * wrong for inline code, where a leading or trailing space is content. This swaps the edge spaces of code-marked text
 * for {@link CODE_EDGE_SPACE} so they survive until the `code` mark renders them (with the CommonMark padding that
 * makes `` `  a  ` `` read back as " a "). Returns the input untouched when no code text has an edge space.
 */
export function protectCodeEdgeSpaces(json: JSONObject): JSONObject {
  const visit = (node: JSONValue): JSONValue => {
    if (Array.isArray(node)) {
      let changed = false;
      const next = node.map((child) => {
        const out = visit(child);
        if (out !== child) changed = true;
        return out;
      });
      return changed ? next : node;
    }
    if (node === null || typeof node !== "object") return node;
    const obj = node as { [key: string]: JSONValue };
    if (obj["type"] === "text" && typeof obj["text"] === "string" && hasCode(obj["marks"])) {
      const text = obj["text"];
      const swapped = text.replace(/^ +| +$/g, (run) => CODE_EDGE_SPACE.repeat(run.length));
      return swapped === text ? node : { ...obj, text: swapped };
    }
    const content = obj["content"];
    if (content === undefined) return node;
    const inner = visit(content);
    return inner === content ? node : { ...obj, content: inner };
  };
  return visit(json) as JSONObject; // as-ok: only text nodes and content arrays are rewritten
}
