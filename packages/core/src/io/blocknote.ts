import type { JSONObject } from "../internal/json.ts";
import { isRecord } from "../internal/json.ts";
import { CURRENT_SCHEMA_VERSION } from "../schema/constants.ts";
import type { Issue } from "../schema/issues.ts";

/** Result of {@link importBlockNote}: a Muharrir document plus everything that did not map one to one. */
export interface BlockNoteImport {
  /** A Muharrir document (not yet normalized: load it through the engine, which validates and repairs it). */
  readonly json: JSONObject;
  readonly issues: readonly Issue[];
}

type Json = Record<string, unknown>;
/** Reports a finding about the input; every function below receives it instead of closing over state. */
type Note = (severity: Issue["severity"], code: string, message: string, path: string) => void;

// module-state-ok: immutable lookup tables, never mutated
const SIMPLE_MARKS: Readonly<Record<string, string>> = {
  bold: "bold",
  italic: "italic",
  underline: "underline",
  strike: "strike",
  code: "code",
};
// module-state-ok: immutable lookup table, never mutated
const LIST_OF: Readonly<Record<string, { list: string; item: string }>> = {
  bulletListItem: { list: "bulletList", item: "listItem" },
  numberedListItem: { list: "orderedList", item: "listItem" },
  checkListItem: { list: "taskList", item: "taskItem" },
};
// module-state-ok: immutable lookup, never mutated
const MEDIA: ReadonlySet<string> = new Set(["image", "video", "audio", "file"]);

const toColor = (value: unknown): string | null =>
  typeof value === "string" && value !== "" && value !== "default" ? value : null;
const asRecord = (value: unknown): Json => (isRecord(value) ? (value as Json) : {});
const asArray = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

function paragraph(content: JSONObject[], attrs: JSONObject = {}): JSONObject {
  return {
    type: "paragraph",
    ...(Object.keys(attrs).length > 0 ? { attrs } : {}),
    ...(content.length > 0 ? { content } : {}),
  };
}

function doc(content: JSONObject[]): JSONObject {
  return { type: "doc", attrs: { schemaVersion: CURRENT_SCHEMA_VERSION }, content };
}

const plain = (value: unknown, marks: JSONObject[]): JSONObject[] =>
  typeof value === "string" && value !== ""
    ? [{ type: "text", text: value, ...(marks.length > 0 ? { marks } : {}) }]
    : [];

function marksOf(styles: unknown, path: string, note: Note): JSONObject[] {
  const marks: JSONObject[] = [];
  for (const [name, value] of Object.entries(asRecord(styles))) {
    if (value === false || value === undefined || value === null) continue;
    const simple = SIMPLE_MARKS[name];
    if (simple) marks.push({ type: simple });
    else if (name === "textColor") {
      if (toColor(value)) marks.push({ type: "textColor", attrs: { color: toColor(value) } });
    } else if (name === "backgroundColor") {
      if (toColor(value)) marks.push({ type: "highlight", attrs: { color: toColor(value) } });
    } else
      note("warn", "blocknote-style-dropped", `Unknown text style "${name}" was dropped.`, path);
  }
  return marks;
}

/** Inline content (`string` | styled text | links | custom inline) as Muharrir text runs. */
function inline(content: unknown, path: string, note: Note): JSONObject[] {
  if (typeof content === "string") return plain(content, []);
  const out: JSONObject[] = [];
  asArray(content).forEach((part, i) => {
    const at = `${path}/${i}`;
    const p = asRecord(part);
    if (p["type"] === "text") out.push(...plain(p["text"], marksOf(p["styles"], at, note)));
    else if (p["type"] === "link" && typeof p["href"] === "string") {
      const link = { type: "link", attrs: { href: p["href"], title: null } };
      for (const run of inline(p["content"], `${at}/content`, note)) {
        const marks = Array.isArray(run["marks"]) ? (run["marks"] as JSONObject[]) : [];
        out.push({ ...run, marks: [...marks, link] });
      }
    } else if (isRecord(part)) {
      // Custom inline content (mentions, …): keep what a reader would see.
      note(
        "warn",
        "blocknote-inline-unknown",
        `Unknown inline content "${String(p["type"])}" was imported as its text.`,
        at,
      );
      out.push(...inline(p["content"], `${at}/content`, note));
    }
  });
  return out;
}

function blockAttrs(props: Json, extra: Json = {}): JSONObject {
  const attrs: JSONObject = { ...extra } as JSONObject; // as-ok: JSON-shaped literals only
  const text = toColor(props["textColor"]);
  const background = toColor(props["backgroundColor"]);
  if (text) attrs["textColor"] = text;
  if (background) attrs["backgroundColor"] = background;
  const align = props["textAlignment"];
  if (typeof align === "string" && align !== "left") attrs["textAlign"] = align;
  return attrs;
}

function cellOf(cell: unknown, header: boolean, path: string, note: Note): JSONObject {
  const wrapped = asRecord(cell)["type"] === "tableCell";
  const props = wrapped ? asRecord(asRecord(cell)["props"]) : {};
  const attrs: JSONObject = {};
  for (const span of ["colspan", "rowspan"] as const) {
    const n = props[span];
    if (typeof n === "number" && n > 1) attrs[span] = n;
  }
  const background = toColor(props["backgroundColor"]);
  if (background) attrs["background"] = background;
  const align = props["textAlignment"];
  if (typeof align === "string" && align !== "left") attrs["align"] = align;
  return {
    type: header ? "tableHeader" : "tableCell",
    ...(Object.keys(attrs).length > 0 ? { attrs } : {}),
    content: [paragraph(inline(wrapped ? asRecord(cell)["content"] : cell, path, note))],
  };
}

function tableOf(block: Json, path: string, note: Note): JSONObject {
  const content = asRecord(block["content"]);
  const headerRows = Number(content["headerRows"] ?? 0) || 0;
  return {
    type: "table",
    content: asArray(content["rows"]).map((row, r) => ({
      type: "tableRow",
      content: asArray(asRecord(row)["cells"]).map((cell, c) =>
        cellOf(cell, r < headerRows, `${path}/content/rows/${r}/cells/${c}`, note),
      ),
    })),
  };
}

function mediaOf(type: string, props: Json, path: string, note: Note): JSONObject {
  const attrs: JSONObject = {};
  if (typeof props["url"] === "string" && props["url"] !== "") attrs["src"] = props["url"];
  if (typeof props["name"] === "string" && props["name"] !== "") attrs["name"] = props["name"];
  const caption = typeof props["caption"] === "string" ? props["caption"] : "";
  if (type === "image" && caption !== "") attrs["alt"] = caption;
  if (typeof props["previewWidth"] === "number")
    note(
      "info",
      "blocknote-prop-dropped",
      "`previewWidth` is a pixel width in BlockNote; Muharrir sizes media in percent, so it was not carried over.",
      path,
    );
  return { type, attrs, ...(type === "file" ? {} : { content: plain(caption, []) }) };
}

/** Blocks of a sibling run; consecutive list items of one kind share a list node. */
function blocksOf(list: unknown[], path: string, depth: number, note: Note): JSONObject[] {
  const out: JSONObject[] = [];
  let run: { kind: string; items: JSONObject[] } | null = null;
  list.forEach((raw, i) => {
    const at = `${path}/${i}`;
    if (!isRecord(raw)) {
      note("warn", "blocknote-invalid-block", "A block that is not an object was skipped.", at);
      return;
    }
    const block = raw as Json;
    const type = typeof block["type"] === "string" ? block["type"] : "paragraph";
    const props = asRecord(block["props"]);
    const children = asArray(block["children"]);
    const text = (): JSONObject[] => inline(block["content"], `${at}/content`, note);
    const listKind = LIST_OF[type];
    if (listKind) {
      const item: JSONObject = {
        type: listKind.item,
        ...(type === "checkListItem" ? { attrs: { checked: props["checked"] === true } } : {}),
        content: [
          paragraph(text(), blockAttrs(props)),
          ...blocksOf(children, `${at}/children`, depth + 1, note),
        ],
      };
      if (run && run.kind === type) run.items.push(item);
      else {
        run = { kind: type, items: [item] };
        out.push({ type: listKind.list, content: run.items });
      }
      return;
    }
    run = null;
    out.push(...nonListBlock(type, block, props, at, text, note));
    if (children.length > 0) {
      note(
        "info",
        "blocknote-children-flattened",
        "Nested blocks under a non-list block follow it as siblings, one indent level deeper.",
        at,
      );
      for (const b of blocksOf(children, `${at}/children`, depth + 1, note))
        out.push(
          b["type"] === "paragraph" || b["type"] === "heading"
            ? { ...b, attrs: { ...asRecord(b["attrs"]), indent: depth + 1 } as JSONObject } // as-ok: JSON-shaped
            : b,
        );
    }
  });
  return out;
}

function nonListBlock(
  type: string,
  block: Json,
  props: Json,
  at: string,
  text: () => JSONObject[],
  note: Note,
): JSONObject[] {
  switch (type) {
    case "paragraph":
      return [paragraph(text(), blockAttrs(props))];
    case "heading": {
      const level = typeof props["level"] === "number" ? props["level"] : 1;
      return [{ type: "heading", attrs: blockAttrs(props, { level }), content: text() }];
    }
    case "quote":
      return [{ type: "blockquote", content: [paragraph(text(), blockAttrs(props))] }];
    case "codeBlock": {
      const code = text()
        .map((t) => String(t["text"] ?? ""))
        .join("");
      return [
        {
          type: "codeBlock",
          attrs: typeof props["language"] === "string" ? { language: props["language"] } : {},
          content: code === "" ? [] : [{ type: "text", text: code }],
        },
      ];
    }
    case "table":
      return [tableOf(block, at, note)];
    default:
      if (MEDIA.has(type)) return [mediaOf(type, props, at, note)];
      note(
        "warn",
        "blocknote-unknown-block",
        `Unknown block type "${type}" was imported as a paragraph of its text.`,
        at,
      );
      return [paragraph(text())];
  }
}

/**
 * Convert the document format of the previous BlockNote-based editor (`Block[]`: `{ id, type, props, content,
 * children }`) into a Muharrir document. The mapping is conservative and **reports what it could not carry** instead of
 * guessing (EC-LOD-08): unknown block types become paragraphs of their text, unknown inline content becomes its text,
 * and block ids are reassigned (BlockNote's UUIDs are not Muharrir ids; the engine mints new ones).
 *
 * @example
 * const { json, issues } = importBlockNote([{ type: "paragraph", content: [{ type: "text", text: "Hi", styles: {} }] }]);
 * @since 1.0.0
 */
export function importBlockNote(input: unknown): BlockNoteImport {
  const issues: Issue[] = [];
  const note: Note = (severity, code, message, path) => {
    issues.push({ severity, code, message, path });
  };
  if (!Array.isArray(input)) {
    note("error", "not-blocknote", "BlockNote content must be an array of blocks.", "");
    return { json: doc([paragraph([])]), issues };
  }
  const out = blocksOf(input, "", 0, note);
  if (input.length > 0)
    note(
      "info",
      "blocknote-ids-reassigned",
      "BlockNote block ids are not Muharrir ids; new ids were assigned.",
      "",
    );
  return { json: doc(out.length > 0 ? out : [paragraph([])]), issues };
}
