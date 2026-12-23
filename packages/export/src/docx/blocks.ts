import { type DocNode, letterDir, num, plainText, str } from "../node.ts";
import { esc } from "../xml.ts";
import { HEADER_FILL, printColor } from "./colors.ts";
import { addRel, type Ctx, lose, loseAttrs } from "./context.ts";
import { dataUri, drawingXml, imageSize } from "./image.ts";
import { inlineXml } from "./inline.ts";
import { isList, numberingOf } from "./lists.ts";
import { tableXml } from "./table.ts";

/** Where we are while walking blocks. */
interface Scope {
  /** Distance of the text from the start margin in twips (quotes, callouts, the inside of a list item). */
  readonly left: number;
  /** Direction set on something around the block. */
  readonly dir?: "rtl" | "ltr";
  /** Style of a plain paragraph here. */
  readonly style?: string;
  /** Physical alignment of the table cell around the block. */
  readonly align?: unknown;
  /** Shade of the paragraphs of a callout, which have the bar of a quote too. */
  readonly fill?: string;
  /** List level of the next list inside, and how many ordered lists are around it. */
  readonly level?: number;
  readonly ordered?: number;
  /** Inside a quote: only text and lists can say so in Word. */
  readonly quote?: boolean;
}

/** What one paragraph adds to what its scope says. */
interface Extra {
  readonly style?: string;
  /** `w:numPr` of the first paragraph of a list item. */
  readonly numbering?: string;
  readonly spacing?: string;
  /** Right after a list and set in like its text: say that it is not one of its items. */
  readonly unlisted?: boolean;
  /** Runs before the content. */
  readonly lead?: (rtl: boolean) => string;
}

/** Twips of one step of indentation, of one list level, and of a quote. */
const STEP = 720;
const QUOTE = 567;

const dirOf = (node: DocNode): "rtl" | "ltr" | undefined => {
  const dir = node.attrs["dir"];
  return dir === "rtl" || dir === "ltr" ? dir : undefined;
};
const within = (scope: Scope, node: DocNode): Scope => {
  const dir = dirOf(node);
  return dir ? { ...scope, dir } : scope;
};

/** How a paragraph reads: its own direction, its letters, what is around it, the text before it. */
function readsRtl(node: DocNode, ctx: Ctx, scope: Scope): boolean {
  const dir = dirOf(node) ?? letterDir(node) ?? scope.dir ?? ctx.flow;
  ctx.flow = dir;
  return dir === "rtl";
}

/** `w:jc`. In a `w:bidi` paragraph Word's `left` and `right` mean start and end. */
function justification(node: DocNode, scope: Scope, rtl: boolean): string {
  switch (node.attrs["textAlign"]) {
    case "center":
      return "center";
    case "end":
      return "right";
    case "justify":
      return "both";
    default:
  }
  const side = scope.align;
  if (side === "center") return "center";
  if (side !== "left" && side !== "right") return "";
  return (side === "right") === rtl ? "left" : "right";
}

/** The bar beside a quote or a callout, on the side its text starts from. */
const bar = (rtl: boolean): string => {
  const line = 'w:val="single" w:sz="18" w:space="8" w:color="9CA3AF"';
  return `<w:pBdr>${rtl ? `<w:left w:val="nil"/><w:right ${line}/>` : `<w:left ${line}/>`}</w:pBdr>`;
};

/** `w:pPr`, its parts in the order the schema has them. */
function paragraphProps(node: DocNode, scope: Scope, extra: Extra, rtl: boolean): string {
  const style = extra.style ?? scope.style ?? "";
  const indent = Math.max(0, Math.trunc(num(node.attrs["indent"], 0)));
  const left = scope.left + indent * STEP;
  const fill = printColor(node.attrs["backgroundColor"])?.fill;
  const shade =
    scope.fill || fill
      ? `<w:shd w:val="clear" w:color="auto" w:fill="${scope.fill ?? fill}"/>`
      : "";
  const jc = justification(node, scope, rtl);
  const unlisted = extra.unlisted === true && indent > 0 && scope.left === 0;
  const body = [
    style ? `<w:pStyle w:val="${style}"/>` : "",
    extra.numbering ?? (unlisted ? '<w:numPr><w:numId w:val="0"/></w:numPr>' : ""),
    // The style of a quote has its bar on the left; text from the right has it on the right.
    scope.fill || (style === "Quote" && rtl) ? bar(rtl) : "",
    shade,
    rtl ? "<w:bidi/>" : "",
    extra.spacing ?? "",
    left > 0 ? `<w:ind w:left="${left}"${extra.numbering ? ' w:hanging="360"' : ""}/>` : "",
    jc ? `<w:jc w:val="${jc}"/>` : "",
  ].join("");
  return body ? `<w:pPr>${body}</w:pPr>` : "";
}

function paragraph(node: DocNode, ctx: Ctx, scope: Scope, extra: Extra = {}): string {
  loseAttrs(ctx, node);
  const rtl = readsRtl(node, ctx, scope);
  return `<w:p>${paragraphProps(node, scope, extra, rtl)}${extra.lead?.(rtl) ?? ""}${inlineXml(node.content, ctx, rtl)}</w:p>`;
}

const run = (text: string, props = ""): string =>
  `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ""}<w:t xml:space="preserve">${esc(text)}</w:t></w:r>`;

/** A paragraph with words the document does not have as text (placeholders). */
function plainParagraph(runs: string, scope: Scope, jc = "", rtl = false): string {
  const props = `${rtl ? "<w:bidi/>" : ""}${scope.left > 0 ? `<w:ind w:left="${scope.left}"/>` : ""}${jc ? `<w:jc w:val="${jc}"/>` : ""}`;
  return `<w:p>${props ? `<w:pPr>${props}</w:pPr>` : ""}${runs}</w:p>`;
}

const EXT: Readonly<Record<string, string>> = {
  "image/png": "png",
  "image/jpeg": "jpeg",
  "image/gif": "gif",
  "image/webp": "webp",
};

function image(node: DocNode, ctx: Ctx, scope: Scope): string {
  loseAttrs(ctx, node);
  if (node.attrs["align"] === "full") lose(ctx, "node", "image", "align");
  const src = str(node.attrs["src"]);
  const alt = str(node.attrs["alt"]);
  const asset = ctx.assets.get(src) ?? dataUri(src);
  const ext = asset ? EXT[asset.mime] : undefined;
  const rtl = (dirOf(node) ?? letterDir(node) ?? scope.dir ?? ctx.flow) === "rtl";
  const align = node.attrs["align"];
  const jc = align === "center" ? "center" : align === "end" ? "right" : "";
  let picture: string;
  if (!asset || !ext) {
    lose(ctx, "node", "image", asset ? "format" : "src");
    picture = run(alt ? `[image: ${alt}]` : "[image]");
  } else {
    const path = `media/image${ctx.media.length + 1}.${ext}`;
    ctx.media.push({ path: `word/${path}`, bytes: asset.bytes, ext });
    const size = imageSize(node, "width" in asset ? asset : {}, asset.bytes);
    picture = drawingXml(ctx, addRel(ctx, "image", path), size, node);
  }
  const out = plainParagraph(picture, scope, jc, rtl);
  if (node.content.length === 0) return out;
  const caption = { ...node, attrs: { dir: node.attrs["dir"], textAlign: align } };
  return out + paragraph(caption, ctx, scope, { style: "Caption" });
}

function list(node: DocNode, ctx: Ctx, outer: Scope, previous: DocNode | undefined): string {
  loseAttrs(ctx, node);
  const scope = within(outer, node);
  const depth = scope.level ?? 0;
  const ordered = scope.ordered ?? 0;
  const { level, numId } = numberingOf(node, { level: depth, ordered, previous }, ctx);
  const numbering = `<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${numId}"/></w:numPr>`;
  // `left` is where the text of level 0 would start minus one level: outside of quotes the numbering itself says it.
  const base = scope.left - depth * STEP;
  const inside: Scope = {
    ...scope,
    left: base + (depth + 1) * STEP,
    level: depth + 1,
    ordered: ordered + (node.type === "orderedList" ? 1 : 0),
  };
  return node.content
    .map((item) => {
      loseAttrs(ctx, item);
      const [head, ...rest] = item.content;
      const lead = head?.type === "paragraph" ? head : EMPTY;
      const glyph = item.attrs["checked"] === true ? "\u2611 " : "\u2610 ";
      const extra: Extra = {
        numbering,
        ...(node.type === "taskList"
          ? { lead: (rtl: boolean) => run(glyph, rtl ? "<w:rtl/>" : "") }
          : {}),
      };
      const own = num(lead.attrs["indent"], 0) > 0 || base > 0 || level !== depth;
      const first = paragraph(lead, ctx, own ? inside : { ...inside, left: 0 }, extra);
      return first + blocks(head === lead ? rest : item.content, ctx, inside);
    })
    .join("");
}

const EMPTY: DocNode = { type: "paragraph", attrs: {}, content: [], text: undefined, marks: [] };

function code(node: DocNode, ctx: Ctx, scope: Scope, next: DocNode | undefined): string {
  loseAttrs(ctx, node);
  const lines = plainText(node).split("\n");
  // Space after the last line: that is also what keeps two blocks in a row apart.
  const last = next?.type === "codeBlock" ? '<w:spacing w:after="120"/>' : "";
  const ind = scope.left > 0 ? `<w:ind w:left="${scope.left}"/>` : "";
  return lines
    .map((line, i) => {
      const spacing = i === lines.length - 1 ? last : "";
      const runs = line
        .split("\t")
        .map((part) => (part ? run(part) : ""))
        .join("<w:r><w:tab/></w:r>");
      return `<w:p><w:pPr><w:pStyle w:val="Code"/>${spacing}${ind}</w:pPr>${runs}</w:p>`;
    })
    .join("");
}

function quote(node: DocNode, ctx: Ctx, outer: Scope, previous: DocNode | undefined): string {
  loseAttrs(ctx, node);
  if (outer.quote) lose(ctx, "node", "blockquote", "nesting");
  const scope: Scope = {
    ...within(outer, node),
    left: outer.left + QUOTE,
    style: "Quote",
    quote: true,
    level: 0,
  };
  return node.content
    .map((child, i) => {
      if (child.type === "paragraph")
        return paragraph(child, ctx, scope, {
          // Space before its first paragraph: that is also what keeps two quotes in a row apart.
          ...(i === 0 && previous?.type === "blockquote"
            ? { spacing: '<w:spacing w:before="240"/>' }
            : {}),
        });
      if (!isList(child) && child.type !== "blockquote") lose(ctx, "node", "blockquote", "content");
      return block(child, ctx, scope, node.content[i - 1], node.content[i + 1]);
    })
    .join("");
}

function table(node: DocNode, ctx: Ctx, outer: Scope): string {
  loseAttrs(ctx, node);
  const dir = dirOf(node) ?? outer.dir;
  const cell = (c: DocNode): string => {
    loseAttrs(ctx, c);
    if (printColor(c.attrs["background"])?.exact === false) lose(ctx, "node", c.type, "background");
    ctx.flow = dir ?? ctx.flow;
    return blocks(c.content, ctx, {
      left: 0,
      align: c.attrs["align"],
      ...(dir ? { dir } : {}),
      ...(c.type === "tableHeader" ? { style: "TableHeading" } : {}),
    });
  };
  const flow = ctx.flow;
  const xml = tableXml(node, cell, dir === "rtl", outer.left);
  ctx.flow = flow; // side by side is not one after the other: cells say nothing about the text below
  // Word wants a paragraph after a table (also at the end of a cell).
  return `${xml}${plainParagraph("", outer)}`;
}

function link(node: DocNode, ctx: Ctx, scope: Scope): string {
  const href = str(node.attrs["url"]) || str(node.attrs["src"]);
  const label = str(node.attrs["title"]) || str(node.attrs["name"]) || href;
  lose(ctx, "node", node.type, "*");
  const words = /^https?:/i.test(href)
    ? `<w:hyperlink r:id="${addRel(ctx, "hyperlink", href)}" w:history="1">${run(label, '<w:rStyle w:val="Hyperlink"/>')}</w:hyperlink>`
    : run(label || `[${node.type}]`);
  const caption =
    node.content.length > 0
      ? paragraph({ ...node, attrs: {} }, ctx, scope, { style: "Caption" })
      : "";
  return plainParagraph(words, scope) + caption;
}

/** Blocks in a row as WordprocessingML. */
export function blocks(nodes: readonly DocNode[], ctx: Ctx, scope: Scope = { left: 0 }): string {
  return nodes.map((n, i) => block(n, ctx, scope, nodes[i - 1], nodes[i + 1])).join("");
}

function block(
  node: DocNode,
  ctx: Ctx,
  scope: Scope,
  previous: DocNode | undefined,
  next: DocNode | undefined,
): string {
  switch (node.type) {
    case "paragraph":
      return paragraph(node, ctx, scope, { unlisted: isList(previous) });
    case "heading": {
      const level = Math.min(6, Math.max(1, Math.trunc(num(node.attrs["level"], 1))));
      return paragraph(node, ctx, scope, {
        style: `Heading${level}`,
        unlisted: isList(previous),
      });
    }
    case "bulletList":
    case "orderedList":
    case "taskList":
      return list(node, ctx, scope, previous);
    case "blockquote":
      return quote(node, ctx, scope, previous);
    case "codeBlock":
      return code(node, ctx, scope, next);
    case "divider":
      loseAttrs(ctx, node);
      return `<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="9CA3AF"/></w:pBdr>${scope.left > 0 ? `<w:ind w:left="${scope.left}"/>` : ""}</w:pPr></w:p>`;
    case "pageBreak":
      loseAttrs(ctx, node);
      return plainParagraph('<w:r><w:br w:type="page"/></w:r>', scope);
    case "table":
      return table(node, ctx, scope);
    case "image":
      return image(node, ctx, scope);
    case "callout":
      loseAttrs(ctx, node);
      lose(ctx, "node", "callout", "variant");
      return blocks(node.content, ctx, {
        ...within(scope, node),
        left: scope.left + QUOTE,
        fill: HEADER_FILL,
        level: 0,
      });
    case "toggle":
      lose(ctx, "node", "toggle", "open");
      return node.content
        .map((part) =>
          part.type === "toggleSummary"
            ? paragraph(part, ctx, scope, { style: "TableHeading" })
            : blocks(part.content, ctx, scope),
        )
        .join("");
    case "columns":
      lose(ctx, "node", "columns", "layout");
      return node.content.map((col) => blocks(col.content, ctx, scope)).join("");
    case "toc":
      loseAttrs(ctx, node);
      return '<w:p><w:fldSimple w:instr="TOC \\o &quot;1-3&quot; \\h \\z \\u"><w:r><w:t>Table of contents (update field)</w:t></w:r></w:fldSimple></w:p>';
    case "mathBlock":
      loseAttrs(ctx, node);
      lose(ctx, "node", "mathBlock", "latex");
      return plainParagraph(run(str(node.attrs["latex"]), "<w:i/><w:iCs/>"), scope, "center");
    case "embed":
    case "bookmark":
    case "video":
    case "audio":
    case "file":
      return link(node, ctx, scope);
    case "database":
      lose(ctx, "node", "database", "*");
      return plainParagraph(run("[database]"), scope);
    case "island":
      lose(ctx, "node", "island", "*");
      return plainParagraph(run("[embedded editor]"), scope);
    default:
      lose(ctx, "node", node.type);
      return node.content.length > 0 && node.content.every((c) => c.text === undefined)
        ? blocks(node.content, ctx, scope)
        : plainParagraph(run(plainText(node)), scope);
  }
}
