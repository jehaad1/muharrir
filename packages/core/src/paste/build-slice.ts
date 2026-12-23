import type { JSONObject } from "../internal/json.ts";
import { type EditorState, Fragment, type ProseNode, Slice } from "../kernel/index.ts";
import { htmlCleaner } from "./clean/load.ts";
import { parseTsv, textToHtml } from "./detect.ts";
import {
  blocksToSlice,
  domToSlice,
  flattenToInline,
  idsIn,
  parseMuharrirClipboard,
  sliceFromJSON,
  withoutIdentity,
  withoutIds,
} from "./slice-ops.ts";
import type { PasteOptions, PastePlan, PasteTarget } from "./types.ts";

/** Inputs of {@link buildSlice}. */
export interface BuildInput {
  readonly plan: PastePlan;
  readonly state: EditorState;
  readonly target: PasteTarget;
  readonly options: PasteOptions;
  readonly document: Document;
  readonly editorId: string;
  /** Alternative representations to fall back on when the primary one cannot be represented. */
  readonly fallbackHtml: string | undefined;
  readonly fallbackText: string | undefined;
  readonly markdownToDoc: (markdown: string) => JSONObject;
  /** Sanitize a slice with the engine's normalizer; `null` when nothing survives. */
  /** `keepThreads`: a cut that moves within the same editor keeps its comment anchors; every other paste sheds them. */
  readonly sanitize: (slice: Slice, keepThreads: boolean) => Slice | null;
}

/** What to apply. */
export type Built =
  | {
      readonly kind: "slice";
      readonly slice: Slice;
      readonly notes: readonly string[];
      readonly by: string;
      readonly keepThreads?: boolean;
    }
  | {
      readonly kind: "text";
      readonly text: string;
      readonly notes: readonly string[];
      readonly by: string;
    }
  | {
      readonly kind: "link";
      readonly href: string;
      readonly notes: readonly string[];
      readonly by: string;
    }
  | { readonly kind: "nothing"; readonly notes: readonly string[]; readonly by: string }
  /** The paste is understood but not allowed (limits): the editor shows a message and changes nothing. */
  | {
      readonly kind: "refused";
      readonly code: "table-too-large";
      readonly notes: readonly string[];
      readonly by: string;
    };

const none = (by: string): Built => ({ kind: "nothing", notes: [], by });

function fromHtml(input: BuildInput, html: string, by: string): Built {
  const cleanPastedHtml = htmlCleaner();
  // `runPaste` waits for the cleaner before building an HTML paste; without it nothing foreign enters uncleaned.
  if (!cleanPastedHtml) return none(`${by}:cleaner-not-loaded`);
  const cleaned = cleanPastedHtml(html, input.document, input.options);
  const tooLarge = (table: Element): boolean =>
    table.querySelectorAll("td,th").length > input.options.maxTableCells;
  if ([...cleaned.body.querySelectorAll("table")].some(tooLarge))
    return { kind: "refused", code: "table-too-large", notes: [], by };
  const slice = domToSlice(
    input.state.schema,
    cleaned.body,
    input.state.selection.$from,
    false,
    input.target.singleBlock === true,
  );
  return { kind: "slice", slice, notes: cleaned.notes, by };
}

/** A table from TSV rows (EC-PST-08/EC-TBL-08): plain cells, never nested, refused above the cell limit. */
function tsvTable(input: BuildInput, text: string): Built | null {
  const { schema } = input.state;
  const tableType = schema.nodes["table"];
  const rowType = schema.nodes["tableRow"];
  const cellType = schema.nodes["tableCell"];
  const para = schema.nodes["paragraph"];
  if (!tableType || !rowType || !cellType || !para || !input.target.features.has("table"))
    return null;
  const rows = parseTsv(text);
  const width = Math.max(...rows.map((r) => r.length));
  if (rows.length * width > input.options.maxTableCells)
    return { kind: "refused", code: "table-too-large", notes: [], by: "tsv-table" };
  const table = tableType.create(
    null,
    rows.map((r) =>
      rowType.create(
        null,
        Array.from({ length: width }, (_, i) =>
          cellType.create(null, para.create(null, r[i] ? schema.text(r[i] as string) : null)),
        ),
      ),
    ),
  );
  return {
    kind: "slice",
    slice: new Slice(Fragment.from(table), 0, 0),
    notes: [],
    by: "tsv-table",
  };
}

/**
 * Markdown for a document that holds one paragraph: the engine keeps one block per document, so the source is
 * converted block by block (blank-line separated) and flattened afterward. A chunk this profile cannot represent
 * (a list) keeps its text, markers dropped.
 */
function singleBlockMarkdown(input: BuildInput, markdown: string): ProseNode[] {
  const { schema } = input.state;
  const para = schema.nodes["paragraph"];
  const blocks: ProseNode[] = [];
  for (const chunk of markdown.split(/\n{2,}/)) {
    const converted = schema.nodeFromJSON(input.markdownToDoc(chunk));
    const text = chunk
      .replace(/^\s*(?:[-*+]|\d+[.)]|>)\s+/gm, "")
      .replace(/\s+/g, " ")
      .trim();
    if (converted.textContent.trim() !== "")
      converted.forEach((child) => {
        blocks.push(child);
      });
    else if (text !== "" && para) blocks.push(para.create(null, schema.text(text)));
  }
  return blocks;
}

function fromText(input: BuildInput, text: string, by: string): Built {
  const parsed = new (
    input.document.defaultView as Window & typeof globalThis
  ).DOMParser().parseFromString(textToHtml(text, input.options.lineBreaks), "text/html");
  const slice = domToSlice(
    input.state.schema,
    parsed.body,
    input.state.selection.$from,
    "full",
    input.target.singleBlock === true,
  );
  return { kind: "slice", slice, notes: [], by };
}

function fromMuharrir(input: BuildInput, raw: string): Built {
  const data = parseMuharrirClipboard(raw);
  const { state } = input;
  if (data) {
    const keepIds = data.cut && data.source === input.editorId && !anyIdInDoc(state, data.slice);
    // A cut that moves text inside its own editor keeps its comment anchors even when the block ids cannot be kept.
    const moved = data.cut && data.source === input.editorId;
    const json = keepIds
      ? data.slice
      : moved
        ? withoutIds(data.slice)
        : withoutIdentity(data.slice);
    const slice = sliceFromJSON(state.schema, json);
    if (slice)
      return {
        kind: "slice",
        slice,
        notes: [],
        by: "muharrir",
        ...(moved ? { keepThreads: true } : {}),
      };
  }
  // The receiving schema cannot represent it (disabled features, other version): neutralize through HTML/text.
  const notes = ["neutralised"];
  if (input.fallbackHtml) {
    const built = fromHtml(input, input.fallbackHtml, "muharrir-html");
    return built.kind === "slice" ? { ...built, notes: [...built.notes, ...notes] } : built;
  }
  if (input.fallbackText !== undefined)
    return { ...fromText(input, input.fallbackText, "muharrir-text"), notes };
  return none("muharrir");
}

function anyIdInDoc(state: EditorState, slice: unknown): boolean {
  const ids = idsIn(slice);
  if (ids.size === 0) return false;
  let found = false;
  state.doc.descendants((node) => {
    const id = node.attrs["id"];
    if (typeof id === "string" && ids.has(id)) found = true;
    return !found;
  });
  return found;
}

function fromLinks(input: BuildInput, urls: readonly string[]): Built {
  const { schema } = input.state;
  const link = schema.marks["link"];
  const para = schema.nodes["paragraph"];
  if (!link || !para) return fromText(input, urls.join("\n\n"), "links-as-text");
  const first = urls[0];
  if (urls.length === 1 && first !== undefined) {
    return input.target.hasSelection
      ? { kind: "link", href: first, notes: [], by: "link" }
      : {
          kind: "slice",
          // Wrapped in an open paragraph: the normalizer works on blocks and would drop the mark from bare text.
          slice: new Slice(
            Fragment.from(para.create(null, schema.text(first, [link.create({ href: first })]))),
            1,
            1,
          ),
          notes: [],
          by: "link",
        };
  }
  const paragraphs = urls.map((u) => para.create(null, schema.text(u, [link.create({ href: u })])));
  const list = schema.nodes["bulletList"];
  const item = schema.nodes["listItem"];
  const blocks =
    list && item && input.target.features.has("bulletList")
      ? [
          list.create(
            null,
            paragraphs.map((p) => item.create(null, p)),
          ),
        ]
      : paragraphs;
  return { kind: "slice", slice: new Slice(Fragment.from(blocks), 0, 0), notes: [], by: "links" };
}

/** Dropped image URLs as image blocks (the normalizer re-checks every `src`, EC-MED-04). */
function fromImages(input: BuildInput, urls: readonly string[]): Built {
  const image = input.state.schema.nodes["image"];
  if (!image) return fromLinks(input, urls);
  const blocks = urls.map((src) => image.create({ src, alt: altFromUrl(src) }));
  return {
    kind: "slice",
    slice: new Slice(Fragment.from(blocks), 0, 0),
    notes: [],
    by: "image-url",
  };
}

/** A readable alternative text from the file name of a URL (`my-photo_1.png` → "my photo 1"); empty when unclear. */
function altFromUrl(url: string): string {
  try {
    const name = decodeURIComponent(new URL(url).pathname.split("/").pop() ?? "");
    return name
      .replace(/\.[a-z0-9]+$/i, "")
      .replace(/[-_+]+/g, " ")
      .trim()
      .slice(0, 120);
  } catch {
    return "";
  }
}

function fromCode(input: BuildInput, code: string, language: string | null): Built {
  const type = input.state.schema.nodes["codeBlock"];
  if (!type) return fromText(input, code, "code-as-text");
  const attrs = language && "language" in (type.spec.attrs ?? {}) ? { language } : null;
  const node = type.create(attrs, code === "" ? null : input.state.schema.text(code));
  return { kind: "slice", slice: new Slice(Fragment.from(node), 0, 0), notes: [], by: "vscode" };
}

/** Whether building this plan may need the HTML cleaner (an HTML paste, or a Muharrir paste with HTML to fall back on). */
export function needsHtmlCleaner(plan: PastePlan, fallbackHtml: string | undefined): boolean {
  return plan.kind === "html" || (plan.kind === "muharrir" && fallbackHtml !== undefined);
}

/** Turn a plan into something the executor can apply. Pure with respect to the editor (reads `state` only). */
export function buildSlice(input: BuildInput): Built {
  const { plan } = input;
  let built: Built;
  switch (plan.kind) {
    case "muharrir":
      built = fromMuharrir(input, plan.json);
      break;
    case "html":
      built = fromHtml(input, plan.html, `html:${plan.source}`);
      break;
    case "markdown": {
      if (input.target.singleBlock === true) {
        const slice = new Slice(Fragment.from(singleBlockMarkdown(input, plan.markdown)), 0, 0);
        built = { kind: "slice", slice, notes: [], by: "markdown" };
        break;
      }
      const doc = input.state.schema.nodeFromJSON(input.markdownToDoc(plan.markdown));
      built = { kind: "slice", slice: blocksToSlice(doc), notes: [], by: "markdown" };
      break;
    }
    case "links":
      built = fromLinks(input, plan.urls);
      break;
    case "images":
      built = fromImages(input, plan.urls);
      break;
    case "code":
      built = fromCode(input, plan.code, plan.language);
      break;
    case "text":
      built =
        (plan.tsv && !input.target.plainOnly ? tsvTable(input, plan.text) : null) ??
        (input.target.plainOnly
          ? { kind: "text", text: plan.text, notes: [], by: "text-plain" }
          : fromText(input, plan.text, plan.tsv ? "tsv" : "text"));
      break;
    default:
      return none(plan.kind);
  }
  if (built.kind !== "slice") return built;
  // A one-paragraph document cannot hold more than one block: flatten first, the normalizer would truncate the rest.
  const incoming = input.target.singleBlock === true ? flattenToInline(built.slice) : built.slice;
  const clean = input.sanitize(incoming, built.keepThreads === true);
  if (!clean) return none(built.by);
  return { ...built, slice: input.target.inlineOnly ? flattenToInline(clean) : clean };
}
