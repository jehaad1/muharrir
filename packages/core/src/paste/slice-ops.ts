import {
  Fragment,
  ProseDOMParser,
  type ProseMark,
  type ProseNode,
  type ResolvedPos,
  type Schema,
  Slice,
} from "../kernel/index.ts";
import { withoutMarks } from "../schema/strip-marks.ts";
import type { PasteSlice } from "./types.ts";

/** MIME type of a Muharrir-to-Muharrir copy. */
export const MUHARRIR_MIME: string = "application/x-muharrir+json";
/** Largest Muharrir clipboard document we try to parse (the rest falls back to HTML/text). */
export const MAX_MUHARRIR_BYTES: number = 8 * 1024 * 1024;

/** The wire format of {@link MUHARRIR_MIME}. */
export interface MuharrirClipboard {
  readonly format: "muharrir-slice";
  readonly version: 1;
  /** Editor id the copy came from (cut → paste in the same editor keeps block ids: it is a move). */
  readonly source: string;
  readonly cut: boolean;
  readonly slice: unknown;
}

/** Parse the clipboard flavor; `null` when it is not a valid Muharrir clipboard document. */
export function parseMuharrirClipboard(raw: string): MuharrirClipboard | null {
  if (raw.length > MAX_MUHARRIR_BYTES) return null;
  try {
    const data: unknown = JSON.parse(raw);
    const c = data as Partial<MuharrirClipboard> | null;
    return c?.format === "muharrir-slice" &&
      c.version === 1 &&
      typeof c.source === "string" &&
      c.slice
      ? {
          format: "muharrir-slice",
          version: 1,
          source: c.source,
          cut: c.cut === true,
          slice: c.slice,
        }
      : null;
  } catch {
    return null;
  }
}

// module-state-ok: immutable lookup table
const IDENTITY_ATTRS = new Set(["id", "uploadId", "commentIds"]);
const MAX_JSON_DEPTH = 128;

/** Remove identity attributes (block ids, upload ids, comment anchors) so a copy never shares them (EC-PST-13). */
export function withoutIdentity(value: unknown, depth = 0): unknown {
  return withoutThreads(stripIdentity(value, depth));
}

/** Like {@link withoutIdentity} but comment anchors stay (a cut that moves text within its own editor). */
export function withoutIds(value: unknown): unknown {
  return stripIdentity(value, 0);
}

function stripIdentity(value: unknown, depth: number): unknown {
  if (depth > MAX_JSON_DEPTH) return null;
  if (Array.isArray(value)) return value.map((v) => stripIdentity(v, depth + 1));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (k === "attrs" && v && typeof v === "object" && !Array.isArray(v)) {
        const attrs: Record<string, unknown> = {};
        for (const [ak, av] of Object.entries(v)) if (!IDENTITY_ATTRS.has(ak)) attrs[ak] = av;
        out[k] = attrs;
      } else out[k] = stripIdentity(v, depth + 1);
    }
    return out;
  }
  return value;
}

/** JSON without comment marks (anchors never travel with a copy). */
export const withoutThreads = (value: unknown): unknown => withoutMarks(value, "comment");

/** Block ids found in a JSON slice. */
export function idsIn(value: unknown, into: Set<string> = new Set(), depth = 0): Set<string> {
  if (depth > MAX_JSON_DEPTH) return into;
  if (Array.isArray(value)) for (const v of value) idsIn(v, into, depth + 1);
  else if (value && typeof value === "object") {
    const attrs = (value as { attrs?: { id?: unknown } }).attrs;
    if (typeof attrs?.id === "string") into.add(attrs.id);
    for (const v of Object.values(value)) if (typeof v === "object") idsIn(v, into, depth + 1);
  }
  return into;
}

/** A slice from JSON for `schema`, or `null` when the receiving schema cannot represent it (disabled features). */
export function sliceFromJSON(schema: Schema, json: unknown): Slice | null {
  try {
    const slice = Slice.fromJSON(schema, json);
    slice.content.forEach((n) => {
      n.check();
    });
    return slice;
  } catch {
    return null;
  }
}

/** `Slice` ↔ the hook-facing JSON form. */
export function toPasteSlice(slice: Slice): PasteSlice {
  const json = slice.toJSON() as { content?: Record<string, unknown>[] } | null; // as-ok: PM JSON
  return { content: json?.content ?? [], openStart: slice.openStart, openEnd: slice.openEnd };
}
/** The inverse of {@link toPasteSlice}; `null` when the schema cannot represent the (hook-modified) content. */
export function fromPasteSlice(schema: Schema, slice: PasteSlice): Slice | null {
  return sliceFromJSON(schema, {
    content: slice.content,
    openStart: slice.openStart,
    openEnd: slice.openEnd,
  });
}

/** Elements that start a new line; flattened to a space in a single-block document. */
const BLOCK_SELECTOR =
  "p,div,h1,h2,h3,h4,h5,h6,li,ul,ol,blockquote,pre,table,thead,tbody,tfoot,tr,td,th,section,article,header,footer,figure,figcaption,details,summary,dl,dt,dd,hr";

/**
 * Flatten pasted DOM to one line before parsing, for a document that holds a single paragraph. Parsing first would
 * drop every block after the first (the schema has no room for them), silently losing text. Inline markup (bold,
 * links …) survives; blocks and `<br>` become single spaces.
 */
function flattenDomToLine(root: HTMLElement): void {
  for (const br of root.querySelectorAll("br")) br.replaceWith(" ");
  for (const el of Array.from(root.querySelectorAll(BLOCK_SELECTOR)).reverse())
    el.replaceWith(...el.childNodes, " ");
  root.normalize();
  // Trim the line's ends (the separator after the last block, a leading break).
  const trim = (node: ChildNode | null, side: "trimStart" | "trimEnd"): void => {
    if (node?.nodeType === 3) node.textContent = (node.textContent ?? "")[side]();
  };
  trim(root.firstChild, "trimStart");
  trim(root.lastChild, "trimEnd");
}

/**
 * Parse cleaned pasted DOM into a slice using the schema's parse rules, in the caret's context. `oneLine` flattens
 * blocks first (a document that holds a single paragraph).
 */
export function domToSlice(
  schema: Schema,
  root: HTMLElement,
  context: ResolvedPos | null,
  preserveWhitespace: boolean | "full",
  oneLine = false,
): Slice {
  if (oneLine) flattenDomToLine(root);
  return ProseDOMParser.fromSchema(schema).parseSlice(root, {
    preserveWhitespace,
    ...(context ? { context } : {}),
  });
}

/** A document node's blocks as a slice; a single text block becomes an open (inline) slice so it merges into the caret. */
export function blocksToSlice(doc: ProseNode): Slice {
  const only = doc.childCount === 1 ? doc.firstChild : null;
  return only?.isTextblock ? new Slice(doc.content, 1, 1) : new Slice(doc.content, 0, 0);
}

/** Heading/caption targets accept inline content only: blocks are flattened to inline text with spaces (EC-PST-11). */
export function flattenToInline(slice: Slice): Slice {
  const parts: ProseNode[] = [];
  const space = (schema: Schema): ProseNode => schema.text(" ");
  slice.content.descendants((node) => {
    if (node.isTextblock) {
      if (parts.length > 0) parts.push(space(node.type.schema));
      node.content.forEach((child) => {
        parts.push(child.type.name === "hardBreak" ? space(node.type.schema) : child);
      });
      return false;
    }
    return !node.isInline;
  });
  if (parts.length === 0 && slice.content.firstChild?.isInline) return slice;
  return new Slice(Fragment.from(parts), 0, 0);
}

/** A text node carrying `marks`. */
export function textNode(schema: Schema, text: string, marks?: readonly ProseMark[]): ProseNode {
  return schema.text(text, marks ? [...marks] : undefined);
}

/** Depth of the first/last-child chain, i.e. the largest valid `openStart`/`openEnd`. */
function openCapacity(fragment: Fragment, side: "first" | "last"): number {
  let depth = 0;
  let node = side === "first" ? fragment.firstChild : fragment.lastChild;
  while (node && !node.isLeaf && node.childCount > 0) {
    depth++;
    node = side === "first" ? node.firstChild : node.lastChild;
  }
  return depth;
}

/**
 * Run a slice through the engine's normalizer (attribute sanitizers, URL policy, structure repair, limits).
 * Pasted markup reaches the schema through `parseHTML`, which does not apply the sanitizers a normal load does,
 * so every pasted slice goes through here (EC-SEC-01). `null` when nothing is left.
 */
export function sanitizeSlice(
  schema: Schema,
  slice: Slice,
  normalize: (content: readonly Record<string, unknown>[]) => readonly Record<string, unknown>[],
  keepThreads = false,
): Slice | null {
  const json = slice.toJSON() as { content?: Record<string, unknown>[] } | null;
  if (!json?.content) return slice;
  // A comment thread belongs to the text it was made on: a copy never duplicates it (docs/internals/collaboration.md §6.2).
  const kept = keepThreads
    ? json.content
    : (withoutThreads(json.content) as Record<string, unknown>[]);
  // The normalizer works on blocks and would drop the marks of bare text (a copied bold word): normalize it inside a
  // paragraph and take the inline content back out.
  const inline = slice.content.firstChild?.isInline === true;
  if (inline) {
    const [para, ...rest] = normalize([{ type: "paragraph", content: kept }]);
    const runs = para?.["content"];
    if (rest.length > 0 || !Array.isArray(runs) || runs.length === 0) return null;
    const inner = sliceFromJSON(schema, { content: runs, openStart: 0, openEnd: 0 });
    return inner ? new Slice(inner.content, 0, 0) : null;
  }
  const content = normalize(kept);
  if (content.length === 0) return null;
  const rebuilt = sliceFromJSON(schema, { content, openStart: 0, openEnd: 0 });
  if (!rebuilt) return null;
  const openStart = Math.min(slice.openStart, openCapacity(rebuilt.content, "first"));
  const openEnd = Math.min(slice.openEnd, openCapacity(rebuilt.content, "last"));
  return new Slice(rebuilt.content, openStart, openEnd);
}
