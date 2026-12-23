import { esc } from "../xml.ts";

const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

/** `[Content_Types].xml` (media extensions are registered on demand). */
export function contentTypes(extensions: ReadonlySet<string>): string {
  const mime: Readonly<Record<string, string>> = {
    png: "image/png",
    jpeg: "image/jpeg",
    gif: "image/gif",
    webp: "image/webp",
    svg: "image/svg+xml",
  };
  const defaults = [...extensions]
    .map(
      (e) => `<Default Extension="${e}" ContentType="${mime[e] ?? "application/octet-stream"}"/>`,
    )
    .join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${defaults}<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/><Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`;
}

/** `_rels/.rels`. */
export const ROOT_RELS: string = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`;

/** One relationship of `word/document.xml`. */
export interface Rel {
  readonly id: string;
  readonly type: "hyperlink" | "image";
  readonly target: string;
}

/** `word/_rels/document.xml.rels`. */
export function documentRels(rels: readonly Rel[]): string {
  const fixed = [
    `<Relationship Id="rIdStyles" Type="${R}/styles" Target="styles.xml"/>`,
    `<Relationship Id="rIdNumbering" Type="${R}/numbering" Target="numbering.xml"/>`,
    `<Relationship Id="rIdSettings" Type="${R}/settings" Target="settings.xml"/>`,
  ];
  const dynamic = rels.map(
    (r) =>
      `<Relationship Id="${r.id}" Type="${R}/${r.type}" Target="${esc(r.target)}"${r.type === "hyperlink" ? ' TargetMode="External"' : ""}/>`,
  );
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${[...fixed, ...dynamic].join("")}</Relationships>`;
}

/** `docProps/core.xml` (fixed timestamps unless the caller passes one: exports are pure). */
export function coreXml(title: string, createdAt: string): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc(title)}</dc:title><dc:creator>Muharrir</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${esc(createdAt)}</dcterms:created></cp:coreProperties>`;
}

/** `word/settings.xml`. */
export const SETTINGS: string = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:settings xmlns:w="${W}"><w:defaultTabStop w:val="720"/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`;

const HEADING_SIZES = [40, 34, 30, 26, 24, 22] as const; // half-points

/** `word/styles.xml`: Normal, Heading 1–6, Quote, Code, Caption, Table Heading, Hyperlink. */
export function stylesXml(lang: string, rtl: boolean): string {
  const headings = HEADING_SIZES.map(
    (size, i) =>
      `<w:style w:type="paragraph" w:styleId="Heading${i + 1}"><w:name w:val="heading ${i + 1}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="${i === 0 ? 360 : 240}" w:after="120"/><w:outlineLvl w:val="${i}"/></w:pPr><w:rPr><w:b/><w:bCs/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr></w:style>`,
  ).join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="${W}"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Arial"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="${esc(lang)}" w:bidi="${rtl ? esc(lang) : "ar-SA"}"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>${headings}<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:pBdr><w:left w:val="single" w:sz="18" w:space="8" w:color="9CA3AF"/></w:pBdr><w:ind w:left="567"/></w:pPr><w:rPr><w:i/><w:iCs/><w:color w:val="4B5563"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Code"><w:name w:val="Code"/><w:basedOn w:val="Normal"/><w:pPr><w:shd w:val="clear" w:color="auto" w:fill="F3F4F6"/><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Caption"><w:name w:val="caption"/><w:basedOn w:val="Normal"/><w:qFormat/><w:rPr><w:color w:val="60636A"/><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="TableHeading"><w:name w:val="Table Heading"/><w:basedOn w:val="Normal"/><w:qFormat/><w:rPr><w:b/><w:bCs/></w:rPr></w:style><w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr></w:style></w:styles>`;
}

/** One list with a numbering instance of its own. */
export interface ListNumbering {
  readonly kind: "bullet" | "ordered" | "task";
  readonly level: number;
  readonly start: number;
  /** Number format of an ordered list. */
  readonly format: string;
}

const BULLETS = ["•", "◦", "▪"] as const;
/** Number formats by nesting, like the editor draws them. */
export const FORMATS: readonly string[] = ["decimal", "lowerLetter", "lowerRoman"];
const LEVELS = [0, 1, 2, 3, 4, 5, 6, 7, 8] as const;

const level = (i: number, fmt: string, text: string, start = 1): string =>
  `<w:lvl w:ilvl="${i}"><w:start w:val="${start}"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="${esc(text)}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 * (i + 1)}" w:hanging="360"/></w:pPr></w:lvl>`;

/**
 * `word/numbering.xml`: abstract 0 = bullets, 1 = ordered, 2 = tasks (no marker: the ☐/☑ glyph is text). Number 1 is
 * the shared bullet instance, 2 the shared task one, 3 and on the lists that need their own.
 */
export function numberingXml(lists: readonly ListNumbering[]): string {
  const abstract = (id: number, levels: readonly string[]): string =>
    `<w:abstractNum w:abstractNumId="${id}"><w:multiLevelType w:val="hybridMultilevel"/>${levels.join("")}</w:abstractNum>`;
  const nums = lists.map((l, n) => {
    const id = l.kind === "bullet" ? 0 : l.kind === "ordered" ? 1 : 2;
    // Restarting is what makes it another list, for bullets too.
    const own = l.kind === "ordered" ? level(l.level, l.format, `%${l.level + 1}.`, l.start) : "";
    const override = `<w:lvlOverride w:ilvl="${l.level}"><w:startOverride w:val="${l.start}"/>${own}</w:lvlOverride>`;
    return `<w:num w:numId="${n + 3}"><w:abstractNumId w:val="${id}"/>${override}</w:num>`;
  });
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:numbering xmlns:w="${W}">${[
    abstract(
      0,
      LEVELS.map((i) => level(i, "bullet", BULLETS[i % 3] ?? "•")),
    ),
    abstract(
      1,
      LEVELS.map((i) => level(i, FORMATS[i % 3] ?? "decimal", `%${i + 1}.`)),
    ),
    abstract(
      2,
      LEVELS.map((i) => level(i, "none", "")),
    ),
  ].join(
    "",
  )}<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="2"/></w:num>${nums.join("")}</w:numbering>`;
}

/** Wrap body XML into `word/document.xml`. */
export function documentXml(body: string): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="${W}" xmlns:r="${R}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`;
}
