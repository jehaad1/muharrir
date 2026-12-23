import type {
  ApplyOptions,
  ApplyReport,
  EditorManifest,
  Operation,
  SerializedBlock,
} from "../agent/types.ts";
import type { CommentsApi } from "../comments/api.ts";
import type { CommentStore } from "../comments/types.ts";
import type { A11yIssue } from "../diagnostics/a11y.ts";
import type { DiagnoseReport } from "../diagnostics/diagnose.ts";
import type { KeyContext, KeyTrace } from "../diagnostics/explain-key.ts";
import type { FlightLog, ReplayResult } from "../diagnostics/flight-recorder.ts";
import type { Metrics } from "../diagnostics/metrics.ts";
import type { BookmarkResolver } from "../embeds-types.ts";
import type { Emitter, Unsubscribe } from "../events/emitter.ts";
import type {
  BlockChange,
  ChangeEvent,
  ChangeSource,
  EditorMode,
  EventMap,
  ExportOptions,
} from "../events/types.ts";
import type { TriggerInfo } from "../features/behaviors/triggers.ts";
import type { DatabaseRegistry } from "../features/database/registry.ts";
import type { IslandRegistry } from "../features/island/registry.ts";
import type { MediaContext } from "../features/media/context.ts";
import type { TableContext } from "../features/table/context.ts";
import type { Translator } from "../i18n/translator.ts";
import type { LocaleDefinition } from "../i18n/types.ts";
import type { BlockId } from "../ids/generate.ts";
import type { Logger } from "../internal/env.ts";
import type { MuharrirError } from "../internal/errors.ts";
import type { JSONObject } from "../internal/json.ts";
import type { Result } from "../internal/result.ts";
import type { ContentType, Exported } from "../io/content-engine.ts";
import type { CountOptions, TextStats } from "../io/stats.ts";
import type { JournalSettings, RecoveryApi } from "../journal/wire.ts";
import type { TiptapEditor } from "../kernel/index.ts";
import type { PasteSettings } from "../paste/types.ts";
import type { ClipboardApi } from "../paste/wire.ts";
import type { Policy, PolicyGuard } from "../policy/policy.ts";
import type { KeyDescriptor } from "../registry/keymap/normalize.ts";
import type { KeymapRegistry } from "../registry/keymap/registry.ts";
import type { AnyFeature, Env } from "../registry/types.ts";
import type { Issue } from "../schema/issues.ts";
import type { AllowNewer } from "../schema/migrate.ts";
import type { SearchSession } from "../search/session.ts";
import type { SortOptions, SortReport } from "../sorting/sort.ts";
import type { SyncAdapter, UserRef } from "../sync/types.ts";
import type { Uploader } from "../uploads/types.ts";
import type { SchemaOptions } from "./compile.ts";
import type { EmbedsApi } from "./embeds-api.ts";
import type { EngineServices } from "./engine-services.ts";
import type { FlagsApi } from "./flags-api.ts";
import type { GhostApi } from "./ghost-api.ts";
import type { UploadSettings, UploadsApi } from "./uploads-api.ts";

export type { MuharrirCommandArgs } from "./command-args.ts";

import type { MuharrirCommandArgs } from "./command-args.ts";

/** Command name. */
export type CommandName = keyof MuharrirCommandArgs;
/** Direct commands: each returns whether it applied. */
export type MuharrirCommands = {
  readonly [K in CommandName]: (...args: MuharrirCommandArgs[K]) => boolean;
};
/** Dry-run variants. */
export type CanCommands = {
  readonly [K in CommandName]: (...args: MuharrirCommandArgs[K]) => boolean;
};
/** Chainable commands applied in a single transaction by `run()`. */
export type ChainCommands = {
  readonly [K in CommandName]: (...args: MuharrirCommandArgs[K]) => ChainCommands;
} & {
  run(): boolean;
};

/** Where to put blocks. */
export type Position =
  | { readonly before: BlockId }
  | { readonly after: BlockId }
  | { readonly startOf: BlockId | "doc" }
  | { readonly endOf: BlockId | "doc" };

/** Per-call options: each call is exactly one transaction. */
export interface BlockOpts {
  readonly source?: ChangeSource;
  readonly addToHistory?: boolean;
}

/** A block to create. */
export interface BlockInput {
  readonly type: string;
  readonly attrs?: Readonly<Record<string, unknown>>;
  readonly text?: string;
  readonly content?: readonly JSONObject[];
}

/** Read-only view of a block. */
export interface BlockRef {
  readonly id: BlockId;
  readonly type: string;
  readonly attrs: Readonly<Record<string, unknown>>;
  readonly depth: number;
  readonly parentId: BlockId | null;
  readonly index: number;
  readonly text: string;
  /** Position before the block at the moment of the call (stable only until the next transaction). */
  readonly pos: number;
  toJSON(): JSONObject;
}

/** Id-based block operations (`docs/internals/api.md §4`). */
export interface BlocksApi {
  get(id: BlockId): BlockRef | null;
  list(options?: {
    type?: string | readonly string[];
    within?: BlockId;
    depth?: number;
  }): readonly BlockRef[];
  insert(
    input: BlockInput | readonly BlockInput[],
    at: Position,
    options?: BlockOpts,
  ): readonly BlockId[];
  update(
    id: BlockId,
    patch: {
      attrs?: Readonly<Record<string, unknown>>;
      text?: string;
      content?: readonly JSONObject[];
    },
    options?: BlockOpts,
  ): boolean;
  turnInto(
    id: BlockId | readonly BlockId[],
    type: string,
    attrs?: Readonly<Record<string, unknown>>,
  ): boolean;
  move(ids: BlockId | readonly BlockId[], to: Position, options?: BlockOpts): boolean;
  /**
   * Move blocks to a place that only takes them wrapped, in ONE undoable step: list items dropped outside a list start a
   * new list of `wrap.type`; paragraphs dropped between list items become items of `wrap.type`. `false` (and nothing
   * changes) when the result would not be valid, for example when the list the items leave would be left empty.
   */
  moveWrapped(
    ids: BlockId | readonly BlockId[],
    to: Position,
    wrap: { readonly kind: "list" | "item"; readonly type: string },
    options?: BlockOpts,
  ): boolean;
  duplicate(ids: BlockId | readonly BlockId[], options?: BlockOpts): readonly BlockId[];
  remove(ids: BlockId | readonly BlockId[], options?: BlockOpts): boolean;
  /** Select whole sibling blocks (a block-range selection); `false` when the ids are not contiguous siblings. */
  select(ids: BlockId | readonly BlockId[]): boolean;
  /** Sort the children of a container (`"doc"` for top-level blocks) in ONE undoable step; `false` if already ordered. */
  sort(parent: BlockId | "doc", options?: SortOptions & BlockOpts): boolean;
  /**
   * Like `sort`, with the details (EC-SRT-03/04/07/11): how many items were sorted, how many were left alone, the key
   * type, whether the values were mixed, and — for a table — why a sort was refused (merged rows). `parent` may be a
   * table block id: its data rows are sorted by `options.column`. `null` when the change was vetoed.
   */
  sortReport(parent: BlockId | "doc", options?: SortOptions & BlockOpts): SortReport | null;
  observe(filter: { id?: BlockId; type?: string }, cb: (change: BlockChange) => void): Unsubscribe;
}

/** Selection-derived state for toolbars (cheap to compute, stable per transaction). */
export interface ActiveState {
  readonly marks: readonly string[];
  /** Type of the textblock containing the selection head. */
  readonly blockType: string;
  readonly headingLevel: number | null;
  /** List kinds enclosing the selection, innermost first. */
  readonly lists: readonly string[];
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly empty: boolean;
  /** Direction of the block at the selection (explicit attr or `null`). */
  readonly blockDir: "ltr" | "rtl" | "auto" | null;
  readonly linkHref: string | null;
  /** Current value of the value marks at the selection (`null` = not set or mixed). */
  readonly textStyle: {
    readonly color: string | null;
    readonly size: string | null;
    readonly family: string | null;
  };
}

/** Cheap selection snapshot. */
export interface SelectionRange {
  readonly from: number;
  readonly to: number;
  readonly empty: boolean;
  readonly blank: boolean;
}

/** Selection snapshot. */
export interface SelectionInfo {
  readonly from: number;
  readonly to: number;
  readonly empty: boolean;
  readonly text: string;
}

/** Options shared by `createEditor`. */
export interface EditorOptions extends SchemaOptions {
  /** The document. An array is only valid with `contentType: "blocknote"` (legacy BlockNote `Block[]`, EC-LOD-08). */
  readonly content?: JSONObject | string | readonly unknown[];
  /** What `content` is: `json` (default), `html`, `markdown`, `text` or `blocknote`. */
  readonly contentType?: ContentType;
  /** Called when loading had to change something: an unknown node, an unsafe link, a newer version. */
  readonly onLoadIssues?: (issues: readonly Issue[]) => void;
  /** A document from a newer version: `readonly` (default) opens it read only, `refuse` throws. `preserve` does the same as `readonly`. */
  readonly allowNewer?: AllowNewer;
  /** `edit` (default), `readOnly`, `commentOnly` or `locked`. A guide for the person, not access control. */
  readonly mode?: EditorMode;
  /** Placeholder text shown in the empty document (default: the locale's `editor.placeholder`). */
  readonly placeholder?: string;
  /** Base text direction (default: from the locale). Blocks still resolve their own direction when `auto`. */
  readonly dir?: "auto" | "ltr" | "rtl";
  /** Accessible name of the editing surface (default: the locale's `editor.label`). */
  readonly ariaLabel?: string;
  /** Extra attributes for the contenteditable element (class names are appended to `muharrir-prose`). */
  readonly attributes?: Readonly<Record<string, string>>;
  /** Language of the interface: a built-in one (`en`, `ar`) or your own definition. Default: `en`. */
  readonly locale?: string | LocaleDefinition;
  /** DOM mount point; omit for headless (works in Node). */
  readonly element?: HTMLElement | null;
  /** When `onChange` runs: after a pause of `idleMs` (400), and at least every `maxWaitMs` (5000) while typing goes on. */
  readonly change?: { readonly idleMs?: number; readonly maxWaitMs?: number };
  /** The document changed. Ask the event for JSON, HTML, Markdown or text; nothing is computed until you do. */
  readonly onChange?: (event: ChangeEvent) => void;
  /** The editor is ready: its content is loaded and every block has an id. */
  readonly onReady?: (editor: MuharrirEditor) => void;
  /**
   * Firehose for host APM (OpenTelemetry bridge): called for EVERY editor event (`change`, `selectionChange`, `upload`,
   * `notice`, …) with its typed payload, before the event's own handlers. A throwing callback is logged, never fatal.
   */
  readonly onEvent?: <K extends keyof EventMap>(name: K, payload: EventMap[K]) => void;
  /** Something failed inside the editor. It keeps running. */
  readonly onError?: (error: MuharrirError) => void;
  /** Compliance hooks (DLP): may veto export/copy/paste/upload/embed/AI and redact text. */
  readonly policy?: Policy;
  /** Paste/copy behavior and hooks (`docs/internals/edge-cases.md §10`). */
  readonly paste?: PasteSettings;
  /** Realtime sync / autosave adapter (`docs/internals/collaboration.md`): OT (`openOtSync`), Yjs (`@muharrir/collab`), or your own. */
  readonly sync?: SyncAdapter;
  /**
   * When the sync adapter is attached: `immediate` (default; headless/server clients) or `onMount` (UI hosts: React
   * StrictMode builds a never-mounted twin of each editor that must not touch the shared adapter).
   */
  readonly syncAttach?: "immediate" | "onMount";
  /** The local user (presence, comments). */
  readonly user?: UserRef;
  /** Comment persistence (`docs/internals/collaboration.md §6`); without it `editor.comments` can read anchors but not create threads. */
  readonly comments?: CommentStore;
  /** Upload adapter (`docs/internals/api.md §6`). Without it files cannot be pasted/dropped/inserted and `editor.uploads.enabled` is false. */
  readonly uploader?: Uploader;
  /** Bookmark metadata adapter (server-side fetch; see `isPublicFetchUrl` for the SSRF guard). */
  readonly bookmarkResolver?: BookmarkResolver;
  /** Upload transport / measurement hooks (tests, native hosts). */
  readonly uploads?: UploadSettings;
  /** Write-ahead journal and crash recovery (`docs/internals/stores.md §4`); off unless a store is given, and ignored while a `sync` adapter owns persistence. */
  readonly journal?: JournalSettings;
  /** Engine services to install (journal, agent, search, sorting). The full entries install all; lean entries none. */
  readonly services?: EngineServices;
  /** Flight-recorder ring size (default 200). */
  readonly flightRecorder?: { readonly capacity?: number };
  /** Where warnings go. Default: nowhere. */
  readonly logger?: Logger;
  /** A name for this editor, used in ids and storage keys. Default: generated. */
  readonly id?: string;
}

/** Arguments of the `update*` media commands (attributes pass through the node's sanitizer). */
export interface MediaUpdate {
  readonly pos: number;
  readonly attrs: Readonly<Record<string, unknown>>;
}

/** The editor instance. */
export interface MuharrirEditor {
  readonly id: string;
  readonly mode: EditorMode;
  /** Effective base direction (`ltr`/`rtl`) for the surrounding UI. */
  readonly dir: "ltr" | "rtl";
  readonly locale: string;
  readonly isReady: boolean;
  readonly isDestroyed: boolean;
  readonly isEditable: boolean;
  readonly env: Env;
  readonly t: Translator;
  readonly version: number;
  readonly dirty: boolean;
  getJSON(options?: { compact?: boolean }): JSONObject;
  getHTML(): string;
  getMarkdown(options?: ExportOptions): Exported;
  getText(): string;
  /** Counters (graphemes, words, blocks) of the live document; formulas are left out unless `include: ["math"]`. */
  stats(options?: CountOptions): TextStats;
  setContent(
    content: JSONObject | string | readonly unknown[],
    options?: { contentType?: ContentType; emit?: boolean; keepHistory?: boolean },
  ): Result<readonly Issue[]>;
  isEmpty(): boolean;
  setMode(mode: EditorMode): void;
  /** Attach the view to a DOM element (idempotent; StrictMode-safe). The editor works headless until mounted. */
  mount(element: HTMLElement): void;
  unmount(): void;
  readonly isMounted: boolean;
  /** Is the mark/node active at the selection (optionally with matching attrs)? */
  isActive(name: string, attrs?: Readonly<Record<string, unknown>>): boolean;
  getAttributes(name: string): Readonly<Record<string, unknown>>;
  /** Everything a toolbar needs, computed once per selection/doc change. */
  activeState(): ActiveState;
  focus(where?: "start" | "end" | "all" | number | boolean): void;
  blur(): void;
  /**
   * Pixels kept free above/below the caret when typing or moving scrolls it into view (sticky host header, docked
   * MobileToolbar, keyboard inset). Takes effect on the next scroll; no-op headless.
   */
  setScrollMargin(margin: { readonly top: number; readonly bottom: number }): void;
  readonly isFocused: boolean;
  readonly blocks: BlocksApi;
  readonly commands: MuharrirCommands;
  chain(): ChainCommands;
  can(): CanCommands;
  readonly selection: {
    get(): SelectionInfo;
    /** Cheap (no text extraction): positions plus `blank` (empty, or only whitespace/block boundaries in a small range). */
    range(): SelectionRange;
    /** Is the caret at the very start / end of the document (first/last text position)? `null` for ranges and elsewhere. */
    edge(): "start" | "end" | "both" | null;
    /** Table UI context at the selection (`null` outside tables). */
    table(): TableContext | null;
    /** Media UI context at the selection (`null` outside media blocks). */
    media(): MediaContext | null;
    set(from: number, to?: number): void;
    /** Put the caret where viewport point (`left`, `top`) is (a click that activated a lazy editor); `false` when unmounted or off the text. */
    atPoint(left: number, top: number): boolean;
    /** Text of a document range (newline between blocks) without touching the selection. */
    textBetween(from: number, to: number): string;
  };
  /** Agent surface: manifest, JSON Schemas and an atomic, id-addressed operation executor (`docs/internals/ai.md`). */
  readonly agent: {
    manifest(): EditorManifest;
    /** System-prompt fragment describing exactly what this editor supports. */
    prompt(): string;
    documentSchema(): Readonly<Record<string, unknown>>;
    operationSchemas(): Readonly<Record<string, Readonly<Record<string, unknown>>>>;
    /** Hash of a block, for `update_block.baseHash` optimistic concurrency. */
    blockHash(id: BlockId): string | null;
    /** Markdown → normalized top-level blocks (what an import of that text would produce). */
    parseMarkdown(markdown: string): readonly JSONObject[];
    /**
     * Replace a document range with Markdown as ONE transaction (agent source): a single paragraph replaces text in
     * place (the block keeps its type and id); anything else swaps the top-level blocks the range touches.
     */
    replaceRange(
      range: { readonly from: number; readonly to: number },
      markdown: string,
      options?: { readonly history?: "new" | "join" },
    ): ApplyReport;
    /** Top-level blocks as Markdown with ids, hashes and positions (what a model reads). */
    serializeBlocks(): readonly SerializedBlock[];
    applyOperations(operations: readonly Operation[], options?: ApplyOptions): ApplyReport;
  };
  /** Declared key bindings: conflict checks, overrides, browser-reserved warnings. */
  readonly keymap: KeymapRegistry;
  /** Policy evaluation (also used by exports); `check` records an audit event. */
  readonly policy: PolicyGuard;
  /** True when the editor fell back to read-only safe mode (content preserved, features disabled). */
  readonly safeMode: boolean;
  readonly diagnostics: {
    /** Accessibility lint (missing alt, skipped heading levels, tables without a header row). O(n): call on idle. */
    a11y(): readonly A11yIssue[];
    diagnose(): DiagnoseReport;
    exportLog(options?: { includeContent?: boolean }): FlightLog;
    replay(log: FlightLog): ReplayResult;
    explainKey(event: KeyDescriptor, context?: Partial<KeyContext>): KeyTrace;
    metrics(): Metrics;
    /** The untouched content that failed to load (safe mode only). */
    rawContent(): unknown;
    /** Report a failure from UI code (a node view that threw) to the host's `onError` as `E_FEATURE`. Never throws. */
    report(error: unknown): void;
  };
  /** Find / replace / replace-all (`docs/internals/search.md`). */
  readonly search: SearchSession;
  /** Copy-as actions and the programmatic paste pipeline. */
  readonly clipboard: ClipboardApi;
  /** The sync adapter in use, if any (status, pending count, flush). */
  readonly sync: SyncAdapter | null;
  /** Comment anchors, orphans and thread creation (`docs/internals/collaboration.md §6`). */
  readonly comments: CommentsApi;
  /** Inline suggestions after the caret (`docs/internals/ai.md §A.3`). */
  readonly ghost: GhostApi;
  /** Transient block highlights (AI review cards, the agent's cursor). */
  readonly flags: FlagsApi;
  /** Files → placeholders → uploads (`docs/internals/edge-cases.md §Uploads`). */
  readonly uploads: UploadsApi;
  /** URL → embed / bookmark conversion. */
  readonly embeds: EmbedsApi;
  /** Mounted islands (embedded editors); the React layer renders child editors into their hosts. */
  readonly islands: IslandRegistry;
  /** Mounted database blocks and the host's creation provider (`@muharrir/database` renders them). */
  readonly databases: DatabaseRegistry;
  /** Unsaved changes from a previous session (needs the `journal` option). */
  readonly recovery: RecoveryApi;
  /** The open typed trigger (`/` slash menu …): the UI renders the menu; the editor tracks where it started. */
  readonly trigger: {
    current(): TriggerInfo | null;
    /** Close it, leaving the typed text (Esc). */
    close(): void;
    /** Delete the typed trigger text (`/query`) in one transaction and close; returns what was removed. */
    consume(): TriggerInfo | null;
  };
  on: Emitter<EventMap>["on"];
  once: Emitter<EventMap>["once"];
  flush(): void;
  markSaved(version?: number): void;
  /** Synchronous per-transaction notification (selection or doc); the basis of `useEditorState` in UI bindings. */
  subscribe(listener: () => void): Unsubscribe;
  /** Increments with every applied transaction (including selection-only ones). */
  readonly revision: number;
  readonly features: ReadonlySet<string>;
  /** Every feature this editor could enable (what it was built from); child editors and static renders reuse it. */
  readonly catalogue: readonly AnyFeature[];
  /** Escape hatch to the underlying engine; the unstable surface (ADR-25). */
  readonly tiptap: TiptapEditor;
  destroy(): void;
}
