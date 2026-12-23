import type { JSONObject } from "@muharrir/core";
import { letterDir, node, toNode } from "../node.ts";
import { elements, first, type XmlElement } from "../xml.ts";
import { backgroundName, realFill } from "./colors.ts";
import { type Inline, readInline } from "./read-inline.ts";
import { type ListNode, listAt, listJson, type Part, startsWithBox } from "./read-list.ts";
import { dropped, isOn, leftOf, type Pkg, property, styleName } from "./read-model.ts";
import { readTable } from "./read-table.ts";

const ALIGN: Readonly<Record<string, string>> = {
  center: "center",
  right: "end",
  end: "end",
  both: "justify",
  distribute: "justify",
};
/** Twips of one step of indentation, and of a quote. */
const STEP = 720;
const QUOTE = 567;
const MAX_INDENT = 8;

/** What a paragraph is, read from its properties and its style. */
interface Para {
  readonly pPr: XmlElement | undefined;
  readonly style: string;
  readonly inline: Inline;
  /** Start indent in twips, inside of the quote it is in. */
  readonly left: number;
  readonly quote: boolean;
}

/** Everything the body reader needs to build lists and group quotes and code. */
class Reader {
  readonly out: JSONObject[] = [];
  private root: ListNode | null = null;
  private current: ListNode | null = null;
  /** The quote or code block being read, and where it goes. */
  private quote: {
    readonly inside: Reader;
    readonly host: Part[];
    readonly left: number;
  } | null = null;
  private code: { readonly lines: string[]; readonly host: Part[] } | null = null;
  /** A table just ended: Word needs a paragraph there, and an empty one is only that. */
  private spacer = false;

  private readonly pkg: Pkg;
  private readonly inCell: boolean;
  constructor(pkg: Pkg, inCell = false) {
    this.pkg = pkg;
    this.inCell = inCell;
  }

  private closeQuote(): void {
    if (!this.quote) return;
    const { inside, host } = this.quote;
    this.quote = null;
    inside.flush();
    host.push(node("blockquote", {}, inside.out));
  }
  private closeCode(): void {
    if (!this.code) return;
    const { lines, host } = this.code;
    this.code = null;
    const text = lines.join("\n");
    host.push({
      type: "codeBlock",
      attrs: { language: null },
      ...(text ? { content: [{ type: "text", text }] } : {}),
    });
  }
  private closeGroups(): void {
    this.closeQuote();
    this.closeCode();
  }
  private flushList(): void {
    if (!this.root) return;
    this.closeGroups();
    this.out.push(listJson(this.root));
    this.root = null;
    this.current = null;
  }
  flush(): void {
    this.closeGroups();
    this.flushList();
  }

  /** Where a block that starts at `left` goes: into the open list item it lines up with, else into the document. */
  private hostAt(left: number): Part[] {
    const list = left > 0 ? listAt(this.current, left) : null;
    const item = list?.items[list.items.length - 1];
    if (list && item) {
      this.current = list;
      return item;
    }
    this.flushList();
    return this.out;
  }

  private listItem(block: JSONObject, numId: string, level: number, left: number | null): boolean {
    const fmt = this.pkg.numbering.get(numId)?.get(level);
    if (!fmt) return false;
    // A marker-less list is how task lists are written: it is a list only when its text starts with a ballot box.
    if (fmt.fmt === "none" && !startsWithBox(block)) return false;
    const kind = fmt.fmt === "bullet" || fmt.fmt === "none" ? "bullet" : "ordered";
    this.closeGroups();
    let cur = this.current;
    while (cur && cur.level > level) cur = cur.parent;
    if (cur && cur.level === level) {
      const goesOn = cur.numId === numId || (cur.counter === fmt.counter && !fmt.restarts);
      if (goesOn && cur.kind === kind) cur.numId = numId;
      else cur = cur.parent;
    }
    if (!cur) this.flushList();
    if (!cur || cur.level < level) {
      const list: ListNode = {
        kind,
        numId,
        counter: fmt.counter,
        level,
        start: fmt.start,
        format: fmt.fmt,
        indent: left ?? fmt.indent,
        parent: cur,
        items: [],
      };
      const host = cur?.items[cur.items.length - 1];
      if (host) host.push(list);
      else this.root = list;
      cur = list;
    }
    cur.items.push([block]);
    this.current = cur;
    return true;
  }

  private attrs(p: Para, inList: boolean, base: number): Record<string, unknown> {
    const { pkg } = this;
    const attrs: Record<string, unknown> = {};
    const text = letterDir(toNode({ content: p.inline.content }));
    if (isOn(property(pkg, p.pPr, "bidi"))) attrs["dir"] = "rtl";
    // Arabic in a paragraph that Word lays out from the left: left to itself the editor would turn it around.
    else if (text === "rtl") attrs["dir"] = "ltr";
    const jc = property(pkg, p.pPr, "jc")?.attrs["val"];
    if (jc && ALIGN[jc]) attrs["textAlign"] = ALIGN[jc];
    // Only a cell can say "at the start" and mean it: its alignment is a side of the page.
    else if (this.inCell && /^(left|start)$/.test(jc ?? "")) attrs["textAlign"] = "start";
    const fill = realFill(first(p.pPr, "shd")?.attrs["fill"]);
    const name = fill && backgroundName(fill);
    if (fill) attrs["backgroundColor"] = name ? `${name}-bg` : `#${fill.toLowerCase()}`;
    const steps = inList ? 0 : Math.round((p.left - base) / STEP);
    if (steps > 0) attrs["indent"] = Math.min(MAX_INDENT, steps);
    const ind = first(p.pPr, "ind")?.attrs;
    if (Number(ind?.["firstLine"] ?? 0) > 0 || (!inList && Number(ind?.["hanging"] ?? 0) > 0))
      dropped(pkg, "paragraph", "firstLine");
    return attrs;
  }

  private codeLine(p: Para): void {
    const host = this.hostAt(p.left);
    this.closeQuote();
    if (this.code?.host !== host) this.closeCode();
    this.code ??= { lines: [], host };
    this.code.lines.push(
      p.inline.content.map((n) => (typeof n["text"] === "string" ? n["text"] : "\n")).join(""),
    );
    // Space after a line of code ends its block: the next one is another.
    if (Number(first(p.pPr, "spacing")?.attrs["after"] ?? 0) > 0) this.closeCode();
  }

  /** A paragraph of a quote: a reader of its own builds what is inside. */
  private quoted(p: Para): void {
    const listed = first(p.pPr, "numPr") !== undefined;
    if (!(this.quote && listed)) {
      const host = this.hostAt(p.left);
      this.closeCode();
      const apart = Number(first(p.pPr, "spacing")?.attrs["before"] ?? 0) > 0;
      if (this.quote?.host !== host || apart) this.closeQuote();
      const left = host === this.out ? 0 : (this.current?.indent ?? 0);
      this.quote ??= { inside: new Reader(this.pkg), host, left };
    }
    const { inside, left } = this.quote;
    inside.place({ ...p, quote: false, left: Math.max(0, p.left - left) });
  }

  /** The heading level a style or an outline level stands for. */
  private heading(p: Para): number | null {
    const named = /^heading ?(\d)$/.exec(p.style)?.[1];
    if (named) return Number(named);
    if (p.style === "title") return 1;
    const outline = Number(property(this.pkg, p.pPr, "outlineLvl")?.attrs["val"] ?? 9);
    return outline >= 0 && outline < 9 ? outline + 1 : null;
  }

  private place(p: Para): void {
    const { pkg } = this;
    const { inline } = p;
    if (p.quote) {
      this.quoted(p);
      return;
    }
    const level = this.heading(p);
    const numPr = property(pkg, p.pPr, "numPr");
    const numId = first(numPr, "numId")?.attrs["val"];
    const ilvl = Number(first(numPr, "ilvl")?.attrs["val"] ?? 0);
    if (numId !== undefined && numId !== "0" && level === null) {
      const item = node("paragraph", this.attrs(p, true, 0), inline.content);
      const left = leftOf(p.pPr) === undefined ? null : p.left;
      if (this.listItem(item, numId, Number.isFinite(ilvl) ? ilvl : 0, left)) {
        this.after(p);
        return;
      }
    }
    // Number 0 is Word's way to say "not in a list", however far in the paragraph starts.
    const host = this.hostAt(numId === "0" ? 0 : p.left);
    this.closeGroups();
    const empty = inline.content.length === 0;
    if (p.style === "caption" && this.caption(host, inline.content)) return;
    const attrs = this.attrs(p, false, host === this.out ? 0 : (this.current?.indent ?? 0));
    if (empty && inline.images.length === 0 && first(first(p.pPr, "pBdr"), "bottom"))
      host.push(node("divider"));
    else if (!empty || (inline.images.length === 0 && !inline.pageBreak && !this.spacer))
      host.push(
        level === null
          ? node("paragraph", attrs, inline.content)
          : node("heading", { level: Math.min(6, Math.max(1, level)), ...attrs }, inline.content),
      );
    this.after(p, attrs);
  }

  /** The words under a picture belong to it. */
  private caption(host: Part[], content: readonly JSONObject[]): boolean {
    const image = host[host.length - 1];
    if (!image || !("type" in image) || image["type"] !== "image" || image["content"]) return false;
    host[host.length - 1] = content.length > 0 ? { ...image, content: [...content] } : image;
    return true;
  }

  /** What hangs on a paragraph and is a block here: its pictures and its page break. */
  private after(p: Para, attrs: Readonly<Record<string, unknown>> = {}): void {
    const { images, content, pageBreak } = p.inline;
    if (images.length === 0 && !pageBreak) return;
    if (images.length > 0 && content.length > 0) dropped(this.pkg, "image", "position");
    const list = this.current;
    const host = list?.items[list.items.length - 1] ?? this.out;
    const { textAlign: align, dir } = attrs;
    const own = {
      ...(align === "center" || align === "end" ? { align } : {}),
      ...(dir === "rtl" ? { dir } : {}),
    };
    for (const image of images)
      host.push({ ...image, attrs: { ...(image["attrs"] as JSONObject), ...own } }); // as-ok: `imageOf` made them
    if (pageBreak) {
      this.flush();
      this.out.push(node("pageBreak"));
    }
  }

  paragraph(p: XmlElement): void {
    const { pkg } = this;
    const pPr = first(p, "pPr");
    const style = styleName(pkg, first(pPr, "pStyle")?.attrs["val"]);
    const inline = readInline(p, pkg);
    if (inline.toc || /^toc/.test(style)) {
      this.flush();
      if (!pkg.tocSeen) {
        pkg.tocSeen = true;
        this.out.push(node("toc"));
      }
      return;
    }
    const quote = /^(quote|intense quote)/.test(style);
    const left = Math.max(0, (leftOf(pPr) ?? 0) - (quote ? QUOTE : 0));
    const para: Para = { pPr, style, inline, left, quote };
    const code = /^(code|source code|html preformatted|preformatted)/.test(style);
    if (code && inline.images.length === 0) this.codeLine(para);
    else this.place(para);
    this.spacer = false;
  }

  table(tbl: XmlElement): void {
    const indent = first(first(tbl, "tblPr"), "tblInd");
    const host = this.hostAt(Number(indent?.attrs["w"] ?? 0));
    this.closeGroups();
    const table = readTable(tbl, this.pkg, (tc) => {
      const reader = new Reader(this.pkg, true);
      reader.cell(tc);
      reader.flush();
      return reader.out.length > 0 ? reader.out : [node("paragraph")];
    });
    if (!table) return;
    host.push(table);
    this.spacer = true;
  }

  /** The blocks of a table cell. The editor has no table in a table: the text of an inner one stays, row by row. */
  private cell(parent: XmlElement): void {
    this.body(parent, (tbl) => {
      dropped(this.pkg, "nestedTable");
      for (const tr of elements(tbl, "tr")) for (const tc of elements(tr, "tc")) this.cell(tc);
    });
  }

  /** Walk block-level elements (descending into content controls and the like). */
  body(parent: XmlElement, table: (tbl: XmlElement) => void = (tbl) => this.table(tbl)): void {
    for (const c of elements(parent)) {
      if (c.name === "p") this.paragraph(c);
      else if (c.name === "tbl") table(c);
      else if (/^(sdt|sdtContent|customXml|ins|moveTo|smartTag)$/.test(c.name)) this.body(c, table);
      else if (/^(altChunk|subDoc)$/.test(c.name)) dropped(this.pkg, "externalContent");
    }
  }
}

/** Convert the `w:body` of a document into Muharrir blocks. */
export function readBody(body: XmlElement, pkg: Pkg): JSONObject[] {
  const reader = new Reader(pkg);
  reader.body(body);
  reader.flush();
  return reader.out;
}
