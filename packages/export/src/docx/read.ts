import { type JSONObject, MuharrirError } from "@muharrir/core";
import { first, parseXml } from "../xml.ts";
import { DEFAULT_ZIP_LIMITS, readZipAsync, type ZipLimits } from "../zip.ts";
import { readBody } from "./read-blocks.ts";
import { type DocxImportReport, type ImportedAsset, loadPackage, lossesOf } from "./read-model.ts";

/** Options of {@link fromDocx}. */
export interface DocxImportOptions {
  /** `asset` (default): images are returned in `assets` and the node `src` is a `docx-asset:` placeholder to upload and swap; `data-uri` inlines them. */
  readonly images?: "asset" | "data-uri";
  readonly limits?: ZipLimits;
}

/** The result of {@link fromDocx}. */
export interface DocxImport {
  /** A Muharrir document (`doc`), to pass to `editor.setContent` (which sanitizes it like any other content). */
  readonly json: JSONObject;
  readonly assets: readonly ImportedAsset[];
  readonly report: DocxImportReport;
}

const decoder = new TextDecoder();

/**
 * Import a Word `.docx`: headings (styles and outline levels), paragraphs, lists (bullet/ordered, nested, task glyphs),
 * tables (column/row spans, header rows), block quotes, code, images, links (http/https/mailto/tel only), bold /
 * italic / underline / strike / sub- / superscript / monospace / highlight, alignment and right-to-left paragraphs.
 * Comments, footnotes, headers/footers, text boxes, fonts, colors, equations… are not representable: they are
 * dropped or flattened and **listed in the report**. Hostile archives are bounded (entries, inflated size, XML depth,
 * no DOCTYPE/entities, unsafe link schemes dropped).
 *
 * @example
 * const { json, assets, report } = await fromDocx(new Uint8Array(await file.arrayBuffer()));
 * @since 1.0.0
 */
export async function fromDocx(
  bytes: Uint8Array,
  options: DocxImportOptions = {},
): Promise<DocxImport> {
  const entries = await readZipAsync(bytes, options.limits ?? DEFAULT_ZIP_LIMITS);
  const files = new Map(entries.map((e) => [e.path, e.data]));
  const main = files.get("word/document.xml");
  if (!main)
    throw new MuharrirError("E_SCHEMA", "Not a Word document: word/document.xml is missing.");
  const pkg = loadPackage(files, options.images ?? "asset");
  for (const [path, type] of [
    ["word/footnotes.xml", "footnote"],
    ["word/endnotes.xml", "footnote"],
    ["word/comments.xml", "comment"],
  ] as const) {
    const part = files.get(path);
    if (part && /<w:(footnote|endnote|comment)\b[^>]*w:id="[1-9]/.test(decoder.decode(part)))
      pkg.losses.set(type, { type, attrs: new Set(["*"]), count: 1 });
  }
  for (const name of files.keys()) {
    if (/^word\/(header|footer)\d*\.xml$/.test(name)) {
      pkg.losses.set("headerFooter", { type: "headerFooter", attrs: new Set(["*"]), count: 1 });
      break;
    }
  }
  const body = first(parseXml(decoder.decode(main)), "body");
  const blocks = body ? readBody(body, pkg) : [];
  return {
    json: { type: "doc", content: blocks.length > 0 ? blocks : [{ type: "paragraph" }] },
    assets: pkg.assets,
    report: { format: "docx", level: "L2", losses: lossesOf(pkg) },
  };
}
