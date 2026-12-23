import type { BlockId } from "../ids/generate.ts";
import type { MuharrirError } from "../internal/errors.ts";
import type { JSONObject } from "../internal/json.ts";
import type { Issue } from "../schema/issues.ts";
import type { UploadEvent } from "../uploads/types.ts";

/** Where a change came from. */
export type ChangeSource =
  | "local"
  | "remote"
  | "paste"
  | "drop"
  | "import"
  | "undo"
  | "redo"
  | "agent"
  | "api"
  | "migration";

/** A block-level change (`docs/internals/api.md §3`). */
export type BlockChange =
  | { readonly kind: "insert"; readonly id: BlockId; readonly type: string }
  | { readonly kind: "update"; readonly id: BlockId; readonly type: string }
  | { readonly kind: "delete"; readonly id: BlockId; readonly type: string };

/** Options for HTML/Markdown export. */
export interface ExportOptions {
  /** Throw instead of reporting when something would be lost (strict fidelity). */
  readonly strict?: boolean;
  /** Markdown only: append the canonical JSON as a sidecar so the file re-imports exactly (`docs/internals/fidelity.md`). */
  readonly sidecar?: boolean;
}

/** Debounced, lazy change notification: never serializes on the keystroke path. */
export interface ChangeEvent {
  readonly source: ChangeSource;
  /** Monotonic local counter. */
  readonly version: number;
  /** Changed since the last `markSaved()`. */
  readonly dirty: boolean;
  /** Lazy block diff since the previous change event. */
  changes(): readonly BlockChange[];
  getJSON(options?: { compact?: boolean }): JSONObject;
  getHTML(options?: ExportOptions): string;
  getMarkdown(options?: ExportOptions): string;
  getText(): string;
}

/** A paste or external drop was handled (`docs/internals/api.md §5`). `files` are the real `File`s for the host's uploader. */
export interface PasteEvent {
  readonly origin: "paste" | "drop";
  /** Flavors present: `muharrir`, `html`, `text`, `vscode`, `uri-list`, `files`. */
  readonly kinds: readonly string[];
  /** Which stage handled it (`muharrir`, `html:google-docs`, `markdown`, `links`, `files`, `blocked` …). */
  readonly handledBy: string;
  readonly files: readonly File[];
  /** Document position of an external drop. */
  readonly pos?: number;
}

/** A short, user-facing message from the editor (paste blocked, copy denied…): hosts show it as a toast. */
export interface NoticeEvent {
  readonly code: string;
  readonly message: string;
  readonly level: "info" | "warning";
}

/** A lone URL pasted into an empty selection. */
export interface UrlPasteEvent {
  readonly url: string;
  /** The inserted link text range. */
  readonly from: number;
  readonly to: number;
  readonly canEmbed: boolean;
  readonly canBookmark: boolean;
}

/** Typed editor events (module-augmentable by features). */
export interface EventMap {
  ready: { readonly issues: readonly Issue[] };
  change: ChangeEvent;
  issues: readonly Issue[];
  selectionChange: { readonly from: number; readonly to: number };
  focus: undefined;
  blur: undefined;
  modeChange: { readonly mode: EditorMode };
  paste: PasteEvent;
  /** UI intent raised by commands that need input (the React layer shows the prompt). */
  urlPrompt: { readonly target: "embed" | "bookmark" };
  /** A single URL was pasted as a link (no selection): the UI may offer *Bookmark / Embed* (EC-EMB-11). */
  urlPaste: UrlPasteEvent;
  notice: NoticeEvent;
  /** A polite screen-reader announcement raised by a command (keyboard block moves…); the UI speaks it, nothing is shown. */
  announce: { readonly message: string };
  /** Upload lifecycle (`queued`, `start`, `progress`, `done`, `error`, `abort`). */
  upload: UploadEvent;
  /** Unsaved changes from a previous session were found in the journal (`editor.recovery`). */
  recovery: { readonly seq: number; readonly at: number; readonly blocks: number };
  /** The user asked to comment on the selection (`Mod-Alt-m`, `editor.comments.request()`): the UI shows the composer. */
  commentRequest: { readonly from: number; readonly to: number };
  /** The user clicked commented text: the threads there, innermost first (the UI opens/cycles them). */
  commentClick: { readonly threadIds: readonly string[] };
  /** A thread was anchored (`created`), unanchored (`detached`) or deleted (`removed`) by `editor.comments`. */
  comment: { readonly type: "created" | "detached" | "removed"; readonly threadId: string };
  error: MuharrirError;
  destroy: undefined;
}

/** Editing mode (switchable without remount). */
export type EditorMode = "edit" | "readOnly" | "commentOnly" | "checkOnly" | "locked";

/** Transaction meta a command sets to have its outcome announced: `{ key, params }` of a message (event `announce`). */
export const ANNOUNCE_META = "muharrir:announce";

/**
 * Transaction meta for a structural change (a block moved, duplicated or edited through the blocks API) that is an
 * undo step of its own on both sides: what is typed right after it starts a new step instead of joining it (EC-UND-06).
 */
export const CLOSE_AFTER_META = "muharrir:closeAfter";
