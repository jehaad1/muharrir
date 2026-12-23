import type { Loss } from "@muharrir/core";
import { elements, first, parseXml, type XmlElement } from "../xml.ts";

/** A file the document embeds, for the host to upload and swap into the image `src`. */
export interface ImportedAsset {
  /** The placeholder stored in the image node's `src` (`docx-asset:word/media/image1.png`). */
  readonly src: string;
  readonly mime: string;
  readonly bytes: Uint8Array;
}

/** What the DOCX had that the document model cannot hold. */
export interface DocxImportReport {
  readonly format: "docx";
  readonly level: "L2";
  readonly losses: readonly Loss[];
}

/** One style of `styles.xml`. */
export interface StyleInfo {
  readonly name: string;
  readonly basedOn: string | undefined;
  readonly outline: number | undefined;
  readonly pPr: XmlElement | undefined;
  readonly rPr: XmlElement | undefined;
}

/** A numbering level. */
export interface NumLevel {
  readonly fmt: string;
  readonly start: number;
  /** Where the text of an item starts, in twips. */
  readonly indent: number;
  /** The definition it counts with: another number with the same one goes on counting, unless it restarts. */
  readonly counter: string;
  readonly restarts: boolean;
}

/** Parsed package context shared by the block and inline readers. */
export interface Pkg {
  readonly styles: ReadonlyMap<string, StyleInfo>;
  /** numId → level → format. */
  readonly numbering: ReadonlyMap<string, ReadonlyMap<number, NumLevel>>;
  readonly rels: ReadonlyMap<
    string,
    { readonly target: string; readonly type: string; readonly external: boolean }
  >;
  readonly files: ReadonlyMap<string, Uint8Array>;
  readonly assets: ImportedAsset[];
  readonly losses: Map<string, { type: string; attrs: Set<string>; count: number }>;
  readonly imagesAs: "asset" | "data-uri";
  /** Set once a TOC field was seen (so one `toc` block is emitted). */
  tocSeen: boolean;
}

const decoder = new TextDecoder();

/** Record something the document model cannot hold. */
export function dropped(pkg: Pkg, type: string, attr = "*"): void {
  const entry = pkg.losses.get(type) ?? { type, attrs: new Set<string>(), count: 0 };
  entry.attrs.add(attr);
  entry.count++;
  pkg.losses.set(type, entry);
}

/** The losses as a stable report list. */
export function lossesOf(pkg: Pkg): Loss[] {
  return [...pkg.losses.values()]
    .map((l) => ({
      kind: "node" as const,
      type: l.type,
      attrs: [...l.attrs].sort(),
      count: l.count,
    }))
    .sort((a, b) => a.type.localeCompare(b.type));
}

const xml = (files: ReadonlyMap<string, Uint8Array>, path: string): XmlElement | undefined => {
  const data = files.get(path);
  return data ? parseXml(decoder.decode(data)) : undefined;
};

/** Parse `styles.xml`, `numbering.xml` and the relationships of the main part. */
export function loadPackage(
  files: ReadonlyMap<string, Uint8Array>,
  imagesAs: "asset" | "data-uri",
): Pkg {
  const styles = new Map<string, StyleInfo>();
  for (const s of elements(xml(files, "word/styles.xml"), "style")) {
    const id = s.attrs["styleId"];
    if (!id) continue;
    const outline = first(first(s, "pPr"), "outlineLvl")?.attrs["val"];
    styles.set(id, {
      name: (first(s, "name")?.attrs["val"] ?? id).toLowerCase(),
      basedOn: first(s, "basedOn")?.attrs["val"],
      outline: outline !== undefined && /^\d+$/.test(outline) ? Number(outline) : undefined,
      pPr: first(s, "pPr"),
      rPr: first(s, "rPr"),
    });
  }
  const abstracts = new Map<string, Map<number, NumLevel>>();
  const numbering = new Map<string, ReadonlyMap<number, NumLevel>>();
  const numXml = xml(files, "word/numbering.xml");
  const readLevel = (l: XmlElement, counter: string): readonly [number, NumLevel] => {
    const ilvl = Number(l.attrs["ilvl"] ?? 0);
    const left = leftOf(first(l, "pPr"));
    return [
      ilvl,
      {
        fmt: first(l, "numFmt")?.attrs["val"] ?? "decimal",
        start: Number(first(l, "start")?.attrs["val"] ?? 1),
        indent: left ?? 720 * (ilvl + 1),
        counter,
        restarts: false,
      },
    ];
  };
  for (const a of elements(numXml, "abstractNum")) {
    const id = a.attrs["abstractNumId"];
    if (id !== undefined)
      abstracts.set(id, new Map(elements(a, "lvl").map((l) => readLevel(l, id))));
  }
  for (const n of elements(numXml, "num")) {
    const id = n.attrs["numId"];
    const abs = first(n, "abstractNumId")?.attrs["val"];
    const shared = abs === undefined ? undefined : abstracts.get(abs);
    if (id === undefined || abs === undefined || !shared) continue;
    const levels = new Map(shared);
    for (const o of elements(n, "lvlOverride")) {
      const lvl = first(o, "lvl");
      if (lvl) levels.set(...readLevel(lvl, abs));
      const at = Number(o.attrs["ilvl"] ?? 0);
      const start = Number(first(o, "startOverride")?.attrs["val"] ?? Number.NaN);
      const level = levels.get(at);
      if (level && Number.isInteger(start)) levels.set(at, { ...level, start, restarts: true });
    }
    numbering.set(id, levels);
  }
  const rels = new Map<string, { target: string; type: string; external: boolean }>();
  for (const r of elements(xml(files, "word/_rels/document.xml.rels"), "Relationship")) {
    const id = r.attrs["Id"] ?? r.attrs["id"];
    const target = r.attrs["Target"] ?? r.attrs["target"];
    if (!id || !target) continue;
    const type = (r.attrs["Type"] ?? r.attrs["type"] ?? "").split("/").pop() ?? "";
    rels.set(id, {
      target,
      type,
      external: (r.attrs["TargetMode"] ?? r.attrs["targetMode"]) === "External",
    });
  }
  return {
    styles,
    numbering,
    rels,
    files,
    assets: [],
    losses: new Map(),
    imagesAs,
    tocSeen: false,
  };
}

/** The start indent of `w:pPr` in twips, when it says one. */
export function leftOf(pPr: XmlElement | undefined): number | undefined {
  const ind = first(pPr, "ind");
  const value = Number(ind?.attrs["left"] ?? ind?.attrs["start"] ?? Number.NaN);
  return Number.isFinite(value) ? value : undefined;
}

/** A style and the styles it is based on, nearest first. */
function chain(pkg: Pkg, id: string | undefined): readonly StyleInfo[] {
  const out: StyleInfo[] = [];
  for (let at = id; at && out.length < 8; ) {
    const info = pkg.styles.get(at);
    if (!info) break;
    out.push(info);
    at = info.basedOn;
  }
  return out;
}

/** A property of a paragraph or a run: its own, else the one of its style (own or inherited). */
export function property(
  pkg: Pkg,
  own: XmlElement | undefined,
  name: string,
): XmlElement | undefined {
  const kind = own?.name === "rPr" ? "rPr" : "pPr";
  const style = first(own, kind === "rPr" ? "rStyle" : "pStyle")?.attrs["val"];
  const direct = first(own, name);
  if (direct) return direct;
  for (const s of chain(pkg, style)) {
    const hit = first(s[kind], name);
    if (hit) return hit;
  }
  return undefined;
}

/** Is an on/off property on? Its presence says yes unless its value says no. */
export function isOn(el: XmlElement | undefined): boolean {
  return el !== undefined && !/^(0|false|off|none)$/.test(el.attrs["val"] ?? "");
}

const KNOWN =
  /^(heading ?\d|title|subtitle|quote|intense quote|code|source code|html preformatted|toc ?\d?|toc heading|caption|table heading)/;

/** The name of the style that decides what a paragraph is (its own or an inherited one), lower-case. */
export function styleName(pkg: Pkg, id: string | undefined): string {
  const styles = chain(pkg, id);
  return (
    styles.find((s) => KNOWN.test(s.name))?.name ??
    styles[0]?.name ??
    id ??
    ""
  ).toLowerCase();
}
