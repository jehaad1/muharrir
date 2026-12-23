import type { JSONObject } from "@muharrir/core";
import { elements, first, textOf, type XmlElement } from "../xml.ts";
import { backgroundName, penColor, realFill, textName } from "./colors.ts";
import { find, imageOf } from "./read-image.ts";
import { dropped, isOn, type Pkg, property } from "./read-model.ts";

const SAFE_HREF = /^(https?:|mailto:|tel:)/i;
const MONO =
  /^(consolas|courier|monaco|menlo|source code|lucida console|cascadia|fira (code|mono)|dejavu sans mono)/i;

interface Link {
  readonly href: string;
  readonly title: string | null;
}

/** The highlight of a run: one of Word's pens, or a shade; `undefined` for none. */
function highlightOf(rPr: XmlElement | undefined, pkg: Pkg): string | null | undefined {
  const pen = first(rPr, "highlight")?.attrs["val"];
  if (pen !== undefined && pen !== "none") {
    const found = penColor(pen);
    if (found && !found.exact) dropped(pkg, "highlight", "color");
    return found?.color ?? null;
  }
  const fill = realFill(first(rPr, "shd")?.attrs["fill"]);
  if (!fill) return undefined;
  const name = backgroundName(fill);
  if (!name) return `#${fill.toLowerCase()}`;
  // The writer colors the text of a named highlight as well; the plain highlight looks yellow and leaves it alone.
  const colored = textName(first(rPr, "color")?.attrs["val"] ?? "") !== null;
  return name === "yellow" && !colored ? null : name;
}

/** Marks of one run (`w:rPr`). */
function marksOf(rPr: XmlElement | undefined, pkg: Pkg, link: Link | null): JSONObject[] {
  const marks: JSONObject[] = [];
  const on = (name: string): boolean => isOn(property(pkg, rPr, name));
  if (on("b")) marks.push({ type: "bold" });
  if (on("i")) marks.push({ type: "italic" });
  // A link is underlined by its style; that is not an underline of its own.
  if (isOn(link ? first(rPr, "u") : property(pkg, rPr, "u"))) marks.push({ type: "underline" });
  if (on("strike") || on("dstrike")) marks.push({ type: "strike" });
  const va = property(pkg, rPr, "vertAlign")?.attrs["val"];
  if (va === "subscript" || va === "superscript") marks.push({ type: va });
  const fonts = property(pkg, rPr, "rFonts")?.attrs;
  const font = fonts?.["ascii"] ?? fonts?.["hAnsi"] ?? "";
  const code = MONO.test(font);
  if (code) marks.push({ type: "code" });
  else if (font && first(rPr, "rFonts")) dropped(pkg, "font", "family");
  if (first(rPr, "sz") || first(rPr, "szCs")) dropped(pkg, "font", "size");
  const highlight = code ? undefined : highlightOf(rPr, pkg);
  if (highlight !== undefined)
    marks.push({ type: "highlight", ...(highlight ? { attrs: { color: highlight } } : {}) });
  const color = first(rPr, "color")?.attrs["val"];
  const name = color ? textName(color) : null;
  if (name && name !== highlight) marks.push({ type: "textColor", attrs: { color: name } });
  else if (color && !name && color !== "auto" && !/^(0563C1|000000)$/i.test(color))
    dropped(pkg, "textColor", "color");
  if (link) marks.push({ type: "link", attrs: { href: link.href, title: link.title } });
  return marks;
}

/** What a paragraph's content produced. */
export interface Inline {
  /** Inline content (text, hard breaks). */
  readonly content: JSONObject[];
  /** Images found in the paragraph (hoisted to blocks after it). */
  readonly images: JSONObject[];
  /** A page break run was present. */
  readonly pageBreak: boolean;
  /** The paragraph is the result of a TOC field. */
  readonly toc: boolean;
}

/** A field that is open: its instructions while they are read, then the link its result carries. */
interface Field {
  instructions: string;
  reading: boolean;
  link: Link | null;
}

/** Containers whose text is not part of the document as it reads now. */
const NOT_TEXT = /^(pPr|rPr|del|moveFrom|sdtPr|sdtEndPr|smartTagPr|customXmlPr|fldData|tcPr)$/;

/** Reads the runs of one paragraph. */
class InlineReader {
  readonly content: JSONObject[] = [];
  readonly images: JSONObject[] = [];
  pageBreak = false;
  toc = false;
  private readonly fields: Field[] = [];

  private readonly pkg: Pkg;
  constructor(pkg: Pkg) {
    this.pkg = pkg;
  }

  private text(text: string, marks: JSONObject[]): void {
    if (text === "" || this.fields.some((f) => f.reading)) return;
    const last = this.content[this.content.length - 1];
    const same =
      last &&
      typeof last["text"] === "string" &&
      JSON.stringify(last["marks"] ?? []) === JSON.stringify(marks);
    if (same) this.content[this.content.length - 1] = { ...last, text: `${last["text"]}${text}` };
    else this.content.push({ type: "text", text, ...(marks.length > 0 ? { marks } : {}) });
  }

  private field(kind: string | undefined): void {
    if (kind === "begin") this.fields.push({ instructions: "", reading: true, link: null });
    else if (kind === "end") this.fields.pop();
    else if (kind === "separate") {
      const field = this.fields[this.fields.length - 1];
      if (!field) return;
      field.reading = false;
      const href = /^\s*HYPERLINK\s+"([^"]*)"/i.exec(field.instructions)?.[1];
      if (href !== undefined && SAFE_HREF.test(href)) field.link = { href, title: null };
      else if (/^\s*HYPERLINK\b/i.test(field.instructions)) dropped(this.pkg, "link", "href");
    }
  }

  private picture(el: XmlElement): void {
    const image = imageOf(el, this.pkg);
    if (image) this.images.push(image);
    const box = find(el, "txbxContent");
    if (!image && !box) dropped(this.pkg, "drawing", "unsupported");
    if (!box) return;
    // The words of a text box stay, in the paragraph the box hangs on.
    dropped(this.pkg, "textBox");
    for (const p of elements(box, "p")) {
      if (this.content.length > 0) this.content.push({ type: "hardBreak" });
      this.walk(p, null);
    }
  }

  private run(r: XmlElement, outer: Link | null): void {
    const { pkg } = this;
    const link = this.fields.findLast((f) => f.link)?.link ?? outer;
    const marks = marksOf(first(r, "rPr"), pkg, link);
    for (const c of elements(r)) {
      switch (c.name) {
        case "t":
          this.text(textOf(c), marks);
          break;
        case "tab":
        case "ptab":
          this.text("\t", marks);
          break;
        case "noBreakHyphen":
          this.text("\u2011", marks);
          break;
        case "softHyphen":
          this.text("\u00AD", marks);
          break;
        case "sym":
          // A picture font: the code says nothing without the font.
          dropped(pkg, "symbol");
          this.text("\uFFFD", marks);
          break;
        case "br":
          if (c.attrs["type"] === "page") this.pageBreak = true;
          else this.content.push({ type: "hardBreak" });
          break;
        case "cr":
          this.content.push({ type: "hardBreak" });
          break;
        case "instrText": {
          const field = this.fields[this.fields.length - 1];
          if (field) field.instructions += textOf(c);
          if (/\bTOC\b/.test(textOf(c))) this.toc = true;
          break;
        }
        case "fldChar":
          this.field(c.attrs["fldCharType"]);
          break;
        case "drawing":
        case "pict":
        case "object":
          this.picture(c);
          break;
        case "AlternateContent":
          this.picture(first(c, "Choice") ?? c);
          break;
        case "ruby":
          dropped(pkg, "ruby");
          this.walk(first(c, "rubyBase") ?? c, link);
          break;
        case "footnoteReference":
        case "endnoteReference":
          dropped(pkg, "footnote");
          break;
        case "commentReference":
          dropped(pkg, "comment");
          break;
        default:
      }
    }
  }

  private hyperlink(el: XmlElement): Link | null {
    const rel = el.attrs["id"] ? this.pkg.rels.get(el.attrs["id"]) : undefined;
    if (rel?.external && SAFE_HREF.test(rel.target))
      return { href: rel.target, title: el.attrs["tooltip"] || null };
    // A place in the document, or an address that is not safe: the words stay.
    dropped(this.pkg, "link", "href");
    return null;
  }

  /** The runs of `parent`, and of whatever contains runs in it (links, insertions, controls, direction changes…). */
  walk(parent: XmlElement, link: Link | null): void {
    for (const c of elements(parent)) {
      if (/^(ins|del|moveTo|moveFrom)$/.test(c.name)) dropped(this.pkg, "trackedChange");
      if (c.name === "r") this.run(c, link);
      else if (c.name === "hyperlink") this.walk(c, this.hyperlink(c) ?? link);
      else if (c.name === "fldSimple" && /\bTOC\b/.test(c.attrs["instr"] ?? "")) this.toc = true;
      else if (c.name === "oMath" || c.name === "oMathPara") {
        dropped(this.pkg, "equation");
        this.text(textOf(c), []);
      } else if (!NOT_TEXT.test(c.name)) this.walk(c, link);
    }
  }
}

/** Read the runs of a paragraph. */
export function readInline(p: XmlElement, pkg: Pkg): Inline {
  const reader = new InlineReader(pkg);
  reader.walk(p, null);
  return reader;
}
