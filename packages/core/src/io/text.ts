import type { JSONObject } from "../internal/json.ts";
import type { ProseNode, Schema } from "../kernel/index.ts";

/** Plain-text export: blocks separated by blank lines, hard breaks as newlines. */
export function docToText(doc: ProseNode): string {
  return doc.textBetween(0, doc.content.size, "\n\n", (node) => {
    if (node.type.name === "hardBreak") return "\n";
    if (node.type.name === "divider") return "---";
    // Inline atoms (mention, date, emoji) describe their own plain text through `spec.muharrirText`.
    const own = node.type.spec["muharrirText"];
    return typeof own === "function" ? String(own(node)) : "";
  });
}

/** Plain-text import: blank-line separated paragraphs; single newlines become hard breaks when available. */
export function textToJSON(text: string, schema: Schema): JSONObject {
  const hasBreak = "hardBreak" in schema.nodes;
  const paragraphs = text
    .replaceAll("\r\n", "\n")
    .replaceAll("\r", "\n")
    .split(/\n{2,}/);
  const content: JSONObject[] = paragraphs.map((p) => {
    const lines = p.split("\n");
    const inline: JSONObject[] = [];
    lines.forEach((line, i) => {
      if (i > 0) inline.push(hasBreak ? { type: "hardBreak" } : { type: "text", text: " " });
      if (line !== "") inline.push({ type: "text", text: line });
    });
    return inline.length > 0 ? { type: "paragraph", content: inline } : { type: "paragraph" };
  });
  return { type: "doc", content };
}
