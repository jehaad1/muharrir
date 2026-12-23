import type { JSONObject, Loss } from "@muharrir/core";
import { writeZip } from "@muharrir/core";
import { paragraphDir, str, toNode } from "../node.ts";
import { blocks } from "./blocks.ts";
import { type Ctx, type DocxAsset, lossList } from "./context.ts";
import {
  contentTypes,
  coreXml,
  documentRels,
  documentXml,
  numberingXml,
  ROOT_RELS,
  SETTINGS,
  stylesXml,
} from "./parts.ts";

/** Options of {@link toDocx}. */
export interface DocxOptions {
  /** Document title (core properties). */
  readonly title?: string;
  /** BCP 47 language of the text (`en-US`, `ar-SA`…); also decides the default paragraph direction of the document. */
  readonly locale?: string;
  /**
   * Images by `src` (bytes + MIME). Without an entry an image becomes a text placeholder and is reported as a loss;
   * `data:` URIs are embedded without any help.
   */
  readonly assets?: ReadonlyMap<string, DocxAsset>;
  /** ISO timestamp for the core properties. Default is fixed so the same input yields the same bytes (pure export). */
  readonly createdAt?: string;
}

/** Fidelity of a DOCX export: portable (L2) with the losses listed. */
export interface DocxReport {
  readonly format: "docx";
  readonly level: "L2";
  readonly losses: readonly Loss[];
}

/** The exported file. */
export interface DocxExport {
  readonly bytes: Uint8Array;
  readonly report: DocxReport;
}

const encoder = new TextEncoder();

/**
 * Export a Muharrir document as a Word `.docx` (WordprocessingML, store-only ZIP) — headings, lists, tables with spans,
 * images with captions, links, marks, colors, alignment, indentation and right-to-left paragraphs. Pure and DOM-free: the same input gives
 * the same bytes. Anything Word cannot represent (callout variants, toggles' open state, math as typeset formulas,
 * databases…) degrades to readable content and is listed in the report — nothing is dropped silently.
 *
 * @example
 * const { bytes, report } = toDocx(editor.getJSON(), { title: "Plan", locale: "ar-SA" });
 * @since 1.0.0
 */
export function toDocx(doc: JSONObject, options: DocxOptions = {}): DocxExport {
  const ctx: Ctx = {
    rels: [],
    media: [],
    assets: options.assets ?? new Map(),
    losses: new Map(),
    lists: [],
    flow: "ltr",
    nextRel: 1,
    nextDrawing: 1,
  };
  const root = toNode(doc);
  const locale = options.locale ?? (str(root.attrs["lang"]) || "en-US");
  const firstBlock = root.content[0];
  const rtlDoc = firstBlock ? paragraphDir(firstBlock) === "rtl" : /^(ar|he|fa|ur)\b/i.test(locale);
  ctx.flow = root.attrs["dir"] === "rtl" ? "rtl" : "ltr";
  const body = blocks(root.content, ctx);
  const extensions = new Set(ctx.media.map((m) => m.ext));
  const files = [
    { path: "[Content_Types].xml", data: encoder.encode(contentTypes(extensions)) },
    { path: "_rels/.rels", data: encoder.encode(ROOT_RELS) },
    {
      path: "docProps/core.xml",
      data: encoder.encode(
        coreXml(options.title ?? "", options.createdAt ?? "1980-01-01T00:00:00Z"),
      ),
    },
    { path: "word/document.xml", data: encoder.encode(documentXml(body)) },
    { path: "word/_rels/document.xml.rels", data: encoder.encode(documentRels(ctx.rels)) },
    { path: "word/styles.xml", data: encoder.encode(stylesXml(locale, rtlDoc)) },
    { path: "word/numbering.xml", data: encoder.encode(numberingXml(ctx.lists)) },
    { path: "word/settings.xml", data: encoder.encode(SETTINGS) },
    ...ctx.media.map((m) => ({ path: m.path, data: m.bytes })),
  ];
  return {
    bytes: writeZip(files),
    report: { format: "docx", level: "L2", losses: lossList(ctx) },
  };
}
