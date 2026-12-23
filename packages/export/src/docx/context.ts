import type { Loss } from "@muharrir/core";
import type { DocNode } from "../node.ts";
import type { ListNumbering, Rel } from "./parts.ts";

/** An image the host can supply for a `src` (bytes + type), used for embedding. */
export interface DocxAsset {
  readonly bytes: Uint8Array;
  readonly mime: string;
  readonly width?: number;
  readonly height?: number;
}

/** Everything the block/inline writers share while one document is built. */
export interface Ctx {
  readonly rels: Rel[];
  readonly media: { readonly path: string; readonly bytes: Uint8Array; readonly ext: string }[];
  readonly assets: ReadonlyMap<string, DocxAsset>;
  readonly losses: Map<
    string,
    { kind: "node" | "mark"; type: string; attrs: Set<string>; count: number }
  >;
  /** Numbering instances beyond the shared bullet (1) and task (2) ones: number 3, 4… */
  readonly lists: ListNumbering[];
  /** How the text so far reads: a paragraph without letters follows it, like in the editor. */
  flow: "rtl" | "ltr";
  nextRel: number;
  nextDrawing: number;
}

/** Record something the DOCX cannot carry (`*` = the construct itself is flattened). */
export function lose(ctx: Ctx, kind: "node" | "mark", type: string, attr = "*"): void {
  const key = `${kind}:${type}`;
  const entry = ctx.losses.get(key) ?? { kind, type, attrs: new Set<string>(), count: 0 };
  entry.attrs.add(attr);
  entry.count++;
  ctx.losses.set(key, entry);
}

/** The collected losses as a report list (stable order). */
export function lossList(ctx: Ctx): Loss[] {
  return [...ctx.losses.values()]
    .map((l) => ({ kind: l.kind, type: l.type, attrs: [...l.attrs].sort(), count: l.count }))
    .sort((a, b) => `${a.kind}:${a.type}`.localeCompare(`${b.kind}:${b.type}`));
}

/** Allocate a relationship id. */
export function addRel(ctx: Ctx, type: Rel["type"], target: string): string {
  const id = `rId${ctx.nextRel++}`;
  ctx.rels.push({ id, type, target });
  return id;
}

/** Attributes the DOCX carries, per node type. What a document sets beyond these is reported, whatever it is. */
const TEXT_BLOCK = ["dir", "textAlign", "indent", "backgroundColor"];
const CARRIED: Readonly<Record<string, readonly string[]>> = {
  paragraph: TEXT_BLOCK,
  heading: [...TEXT_BLOCK, "level"],
  blockquote: ["dir"],
  bulletList: ["dir"],
  orderedList: ["dir", "start", "type"],
  taskItem: ["checked"],
  callout: ["dir"],
  table: ["dir"],
  tableCell: ["colspan", "rowspan", "colwidth", "align", "background"],
  tableHeader: ["colspan", "rowspan", "colwidth", "align", "background"],
  image: [
    ...["src", "alt", "title", "align", "width", "aspectRatio", "dir"],
    ...["naturalWidth", "naturalHeight", "blurhash", "textAlign"],
  ],
  mathBlock: ["latex"],
};
/** Bookkeeping of the editor, not content. */
const INTERNAL: readonly string[] = ["id", "uploadId", "commentIds"];
const unset = (v: unknown): boolean =>
  v === null || v === undefined || v === false || v === "" || (Array.isArray(v) && v.length === 0);

/** Report every attribute the document sets on `node` that the DOCX has no place for. */
export function loseAttrs(ctx: Ctx, node: DocNode): void {
  const carried = CARRIED[node.type] ?? [];
  for (const [name, value] of Object.entries(node.attrs))
    if (!unset(value) && !INTERNAL.includes(name) && !carried.includes(name))
      lose(ctx, "node", node.type, name);
}
