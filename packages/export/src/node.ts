import { isRecord, type JSONObject } from "@muharrir/core";

/** A document node as stored (`type`, `attrs`, `content`, `text`, `marks`). */
export interface DocNode {
  readonly type: string;
  readonly attrs: Readonly<Record<string, unknown>>;
  readonly content: readonly DocNode[];
  readonly text: string | undefined;
  readonly marks: readonly {
    readonly type: string;
    readonly attrs: Readonly<Record<string, unknown>>;
  }[];
}

/** Read stored JSON as a {@link DocNode} tree (tolerant: unknown shapes become empty nodes, never throw). */
export function toNode(value: unknown): DocNode {
  if (!isRecord(value))
    return { type: "paragraph", attrs: {}, content: [], text: undefined, marks: [] };
  const content = Array.isArray(value["content"]) ? value["content"].map(toNode) : [];
  const marks = Array.isArray(value["marks"])
    ? value["marks"].flatMap((m) =>
        isRecord(m) && typeof m["type"] === "string"
          ? [{ type: m["type"], attrs: isRecord(m["attrs"]) ? m["attrs"] : {} }]
          : [],
      )
    : [];
  return {
    type: typeof value["type"] === "string" ? value["type"] : "paragraph",
    attrs: isRecord(value["attrs"]) ? value["attrs"] : {},
    content,
    text: typeof value["text"] === "string" ? value["text"] : undefined,
    marks,
  };
}

/** Build a JSON node (what the importers return). */
export function node(
  type: string,
  attrs?: Readonly<Record<string, unknown>>,
  content?: readonly JSONObject[],
): JSONObject {
  return {
    type,
    ...(attrs && Object.keys(attrs).length > 0 ? { attrs: { ...attrs } as JSONObject } : {}),
    ...(content && content.length > 0 ? { content: [...content] } : {}),
  } as JSONObject; // as-ok: assembled from JSON-safe parts
}

/** Plain text of a node (inline atoms contribute their visible text). */
export function plainText(n: DocNode): string {
  if (n.text !== undefined) return n.text;
  if (n.type === "hardBreak") return "\n";
  if (n.type === "mention") return `@${str(n.attrs["label"])}`;
  if (n.type === "date") return str(n.attrs["value"]);
  if (n.type === "emoji") return str(n.attrs["char"]) || `:${str(n.attrs["name"])}:`;
  if (n.type === "mathInline") return str(n.attrs["latex"]);
  return n.content.map(plainText).join("");
}

/** A string attribute, or `""`. */
export function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** A finite number attribute, or `fallback`. */
export function num(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

// Strong right-to-left letters: Hebrew, Arabic, Syriac, Thaana, NKo, Arabic presentation forms.
const RTL_LETTER = /[֐-ࣿיִ-﷿ﹰ-ﻼ]/u;
const LTR_LETTER = /\p{L}/u;

/** The way the letters of a paragraph read: the first strong one decides (`null`: it has none). */
export function letterDir(n: DocNode): "rtl" | "ltr" | null {
  for (const ch of plainText(n)) {
    if (RTL_LETTER.test(ch)) return "rtl";
    if (LTR_LETTER.test(ch)) return "ltr";
  }
  return null;
}

/** Direction of a paragraph: its explicit `dir`, else its first strong letter (like `dir="auto"`). */
export function paragraphDir(n: DocNode): "rtl" | "ltr" {
  const explicit = n.attrs["dir"];
  return explicit === "rtl" || explicit === "ltr" ? explicit : (letterDir(n) ?? "ltr");
}
