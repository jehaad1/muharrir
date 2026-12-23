import { type DocNode, plainText, str } from "../node.ts";
import { esc } from "../xml.ts";
import { HEADER_FILL, printColor } from "./colors.ts";
import { addRel, type Ctx, lose } from "./context.ts";

const SAFE_HREF = /^(https?:|mailto:|tel:)/i;

/** Order of run properties in the schema (Word refuses or repairs a file that has them in another one). */
const RUN_ORDER = [
  ...["rStyle", "rFonts", "b", "bCs", "i", "iCs", "strike"],
  ...["color", "u", "shd", "vertAlign", "rtl"],
] as const;
type RunProp = (typeof RUN_ORDER)[number];

const shade = (fill: string): string => `w:val="clear" w:color="auto" w:fill="${fill}"`;

/** Run properties for a text node's marks. */
function runProps(node: DocNode, ctx: Ctx, rtl: boolean): string {
  const props = new Map<RunProp, string>(rtl ? [["rtl", ""]] : []);
  const color = (value: unknown, mark: string): ReturnType<typeof printColor> => {
    const c = printColor(value);
    if (c && !c.exact) lose(ctx, "mark", mark, "color");
    return c;
  };
  for (const mark of node.marks) {
    switch (mark.type) {
      case "bold":
        props.set("b", "").set("bCs", "");
        break;
      case "italic":
        props.set("i", "").set("iCs", "");
        break;
      case "underline":
        props.set("u", 'w:val="single"');
        break;
      case "strike":
        props.set("strike", "");
        break;
      case "code":
        props.set("rFonts", 'w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"');
        props.set("shd", shade(HEADER_FILL));
        break;
      case "highlight": {
        const own = color(mark.attrs["color"], "highlight");
        props.set("shd", shade((own ?? printColor("yellow"))?.fill ?? "FFFF00"));
        // A named highlight colors its text too; without a name the text keeps its own color.
        if (own && own.text !== own.fill && !props.has("color"))
          props.set("color", `w:val="${own.text}"`);
        break;
      }
      case "textColor": {
        const own = color(mark.attrs["color"], "textColor");
        if (own) props.set("color", `w:val="${own.text}"`);
        break;
      }
      case "subscript":
      case "superscript":
        props.set("vertAlign", `w:val="${mark.type}"`);
        break;
      case "link":
        if (SAFE_HREF.test(str(mark.attrs["href"]))) props.set("rStyle", 'w:val="Hyperlink"');
        break;
      default:
        lose(ctx, "mark", mark.type);
    }
  }
  return RUN_ORDER.flatMap((name) => {
    const attrs = props.get(name);
    return attrs === undefined ? [] : [`<w:${name}${attrs ? ` ${attrs}` : ""}/>`];
  }).join("");
}

function textRuns(text: string, props: string): string {
  const parts = text.split(/(\t|\r?\n)/);
  const rpr = props ? `<w:rPr>${props}</w:rPr>` : "";
  return parts
    .map((part) => {
      if (part === "") return "";
      if (part === "\t") return `<w:r>${rpr}<w:tab/></w:r>`;
      if (part === "\n" || part === "\r\n") return `<w:r>${rpr}<w:br/></w:r>`;
      return `<w:r>${rpr}<w:t xml:space="preserve">${esc(part)}</w:t></w:r>`;
    })
    .join("");
}

/** Inline content of a block as runs (text, hard breaks, inline atoms, images are block-level and handled elsewhere). */
export function inlineXml(nodes: readonly DocNode[], ctx: Ctx, rtl: boolean): string {
  return nodes.map((n) => inlineNode(n, ctx, rtl)).join("");
}

function inlineNode(n: DocNode, ctx: Ctx, rtl: boolean): string {
  if (n.text !== undefined) {
    const runs = textRuns(n.text, runProps(n, ctx, rtl));
    const link = n.marks.find((m) => m.type === "link");
    const href = link ? str(link.attrs["href"]) : "";
    if (!link) return runs;
    if (!SAFE_HREF.test(href)) {
      lose(ctx, "mark", "link", "href");
      return runs;
    }
    const title = str(link.attrs["title"]);
    return `<w:hyperlink r:id="${addRel(ctx, "hyperlink", href)}"${title ? ` w:tooltip="${esc(title)}"` : ""} w:history="1">${runs}</w:hyperlink>`;
  }
  switch (n.type) {
    case "hardBreak":
      return "<w:r><w:br/></w:r>";
    case "mention":
    case "date":
      // The words stay; who or which day they stand for does not.
      lose(ctx, "node", n.type);
      return textRuns(plainText(n), rtl ? "<w:rtl/>" : "");
    case "emoji":
      if (str(n.attrs["char"]) === "") lose(ctx, "node", "emoji", "name");
      return textRuns(plainText(n), rtl ? "<w:rtl/>" : "");
    case "mathInline":
      lose(ctx, "node", "mathInline", "latex");
      return textRuns(plainText(n), `<w:i/><w:iCs/>${rtl ? "<w:rtl/>" : ""}`);
    default:
      lose(ctx, "node", n.type);
      return textRuns(plainText(n), rtl ? "<w:rtl/>" : "");
  }
}
