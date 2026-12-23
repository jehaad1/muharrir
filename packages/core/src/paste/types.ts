/** What a `paste`/`drop` carried, already read out of the browser's `DataTransfer` (so the planner stays pure). */
export interface ClipboardPayload {
  /** `text/html`. */
  readonly html?: string;
  /** `text/plain`. */
  readonly text?: string;
  /** `application/x-muharrir+json` (a copy from another Muharrir editor). */
  readonly muharrir?: string;
  /** `vscode-editor-data` (a copy from VS Code / an IDE). */
  readonly vscode?: string;
  /** `text/uri-list`. */
  readonly uriList?: string;
  /** Files on the clipboard (images from screenshots, files from the OS). Contents are never read here. */
  readonly files?: readonly {
    readonly name: string;
    readonly type: string;
    readonly size: number;
  }[];
}

/** Where pasted HTML came from (drives the cleaner). */
export type PasteSource =
  | "google-docs"
  | "word"
  | "excel"
  | "sheets"
  | "notion"
  | "web"
  | "generic";

/** Tunable paste behavior (`docs/internals/edge-cases.md §10`). */
export interface PasteOptions {
  /** Treat Markdown-looking plain text as Markdown: `auto` parses it, `never` pastes literally (default `auto`). */
  readonly markdown: "auto" | "never";
  /** Single newline in plain text: a hard break or a new paragraph (default `break`). */
  readonly lineBreaks: "break" | "paragraph";
  /**
   * Inline colors from other apps: `map` (default) turns them into the nearest color token, `keep` keeps the hex
   * value, `drop` removes them. Near-black/near-white (the page's own text and background) are always dropped.
   * Only editors with the `textColor` / `highlight` features read them.
   */
  readonly colors: "drop" | "map" | "keep";
  /**
   * Font sizes and families from other apps: `map` (default) turns sizes into the nearest size token (body size = no
   * mark) and serif families into `serif`; `keep` keeps pixel sizes and family ids the editor allows; `drop` removes them.
   * Only editors with the `fontSize` / `fontFamily` features read them.
   */
  readonly fonts: "drop" | "map" | "keep";
  /** Refuse pastes larger than this (bytes of HTML or text, default 5 MB). */
  readonly maxBytes: number;
  /** Tables with more cells than this are refused (EC-TBL-13); also bounds TSV → table. */
  readonly maxTableCells: number;
  /** Cap on elements parsed from one paste (pathological `div` nesting); the rest is dropped with a notice. */
  readonly maxElements: number;
  /**
   * An image URL dropped on the editor (a drag from another tab or app): `image` (default) inserts an image block
   * that points at the URL — nothing is fetched and the URL goes through the same policy as any `src` (EC-MED-04);
   * `link` keeps the old behavior (a link). Pasting a URL stays a link either way.
   */
  readonly imageUrls: "image" | "link";
  /**
   * Copy dropped image URLs into your storage instead of hot-linking: each image is fetched in the browser and sent
   * through the editor's `uploader`; an image that cannot be fetched (CORS, offline) falls back to a block pointing at
   * the original URL. Needs `uploader`; ignored without one.
   */
  readonly rehostImages: boolean;
  /**
   * Pictures a pasted web page points at (`http:` and `https:` sources): `keep` (default) inserts an image block that
   * hot-links the address; `drop` leaves the alt text instead, for a host whose content policy refuses remote images
   * (they would show as broken pictures that retry). Pictures that travel inside the clipboard (`data:`, `blob:`) stay.
   */
  readonly remoteImages: "keep" | "drop";
}

/** Defaults for {@link PasteOptions}. */
export const PASTE_DEFAULTS: PasteOptions = {
  markdown: "auto",
  lineBreaks: "break",
  colors: "map",
  fonts: "map",
  maxTableCells: 5000,
  maxBytes: 5 * 1024 * 1024,
  maxElements: 200_000,
  imageUrls: "image",
  rehostImages: false,
  remoteImages: "keep",
};

/** The caret context a paste lands in. */
export interface PasteTarget {
  /** Plain text only (code block, inline code, math). */
  readonly plainOnly: boolean;
  /** The target holds inline content only (heading, caption): blocks are flattened to text. */
  readonly inlineOnly: boolean;
  /** The whole document is one paragraph (`inline` profile): pasted blocks and line breaks are flattened to one line. */
  readonly singleBlock?: boolean;
  /** The selection is non-empty (a pasted URL then wraps it in a link). */
  readonly hasSelection: boolean;
  /** Names of enabled features (`link`, `lists`, `codeBlock` …). */
  readonly features: ReadonlySet<string>;
}

/** What to do with a paste (the result of {@link planPaste}). */
export type PastePlan =
  | { readonly kind: "none"; readonly reason: "empty" }
  | { readonly kind: "files"; readonly files: NonNullable<ClipboardPayload["files"]> }
  | { readonly kind: "too-large"; readonly bytes: number }
  | { readonly kind: "muharrir"; readonly json: string }
  | { readonly kind: "code"; readonly code: string; readonly language: string | null }
  | { readonly kind: "markdown"; readonly markdown: string }
  | {
      readonly kind: "html";
      readonly html: string;
      readonly source: PasteSource;
      readonly notes: readonly string[];
    }
  | { readonly kind: "links"; readonly urls: readonly string[] }
  | { readonly kind: "images"; readonly urls: readonly string[] }
  | { readonly kind: "text"; readonly text: string; readonly tsv: boolean };

/** What a paste hook is told about the paste it is transforming. */
export interface PasteHookContext {
  readonly origin: "paste" | "drop";
  readonly target: PasteTarget;
}

/** A pasted slice in JSON form (blocks as TipTap/ProseMirror JSON), so hooks never see engine types. */
export interface PasteSlice {
  readonly content: readonly Record<string, unknown>[];
  readonly openStart: number;
  readonly openEnd: number;
}

/**
 * Host hooks (`docs/internals/api.md §5`). They run in this order: `transformPastedText` → `transformPastedHTML` → default pipeline
 * → `transformPastedSlice`. A hook that throws is isolated (`onError`) and the default pipeline continues (EC-PST-20).
 */
export interface PasteHooks {
  transformPastedText?(text: string, ctx: PasteHookContext): string;
  transformPastedHTML?(html: string, ctx: PasteHookContext): string;
  transformPastedSlice?(slice: PasteSlice, ctx: PasteHookContext): PasteSlice;
}

/** The `paste` editor option. */
export interface PasteSettings extends Partial<PasteOptions> {
  readonly hooks?: PasteHooks;
  /** Copy/cut with an empty selection: nothing (default) or the current block. */
  readonly emptySelectionCopy?: "none" | "block";
}
