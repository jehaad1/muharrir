import type { JSONObject } from "../internal/json.ts";
import type { KeyValueStore } from "../stores/types.ts";
import type { Transport, Uploader, UploadKind } from "../uploads/types.ts";

/** One uploaded file as the host receives it in {@link ChatMessage.attachments}. */
export interface ChatAttachment {
  readonly id: string;
  readonly name: string;
  readonly size: number;
  readonly mime: string;
  readonly kind: UploadKind;
  /** Where the object is readable (the uploader's `publicUrl`). */
  readonly url: string;
}

/** What `onSubmit` receives: ONE snapshot of the composer, in every output format (EC-CHT-14). */
export interface ChatMessage {
  /** Lossless Muharrir JSON. */
  readonly json: JSONObject;
  /** Portable Markdown (mentions as `@label`). */
  readonly markdown: string;
  /** Plain text for notifications and search. */
  readonly text: string;
  readonly attachments: readonly ChatAttachment[];
  /** Structured mention refs (`id` as stored in the document), in document order. */
  readonly mentions: readonly { readonly id: string; readonly label: string }[];
  /** Stable across retries of the SAME content: the host de-duplicates on it (EC-CHT-03). */
  readonly idempotencyKey: string;
}

/** Status of one tray item. */
export type TrayStatus = "uploading" | "done" | "failed";

/** One item of the attachments tray. */
export interface TrayItem {
  readonly id: string;
  readonly name: string;
  readonly size: number;
  readonly kind: UploadKind;
  readonly status: TrayStatus;
  /** 0..1 */
  readonly progress: number;
  readonly error: string | null;
}

/** Limits the composer enforces (the host re-validates on the server). */
export interface ChatLimits {
  readonly characters?: number;
  readonly words?: number;
  readonly mentions?: number;
  readonly attachments?: number;
}

/** Which limits are exceeded right now. */
export interface ChatOver {
  readonly characters: boolean;
  readonly words: boolean;
  readonly mentions: boolean;
  readonly attachments: boolean;
}

/** Why a submit did nothing (never an exception: expected outcomes are values). */
export type SubmitBlock =
  | "pending"
  | "composing"
  | "empty"
  | "over-limit"
  | "uploading"
  | "upload-failed"
  | "disabled";

/** Result of `submit()`. */
export type SubmitOutcome =
  | { readonly sent: true; readonly message: ChatMessage }
  | { readonly sent: false; readonly reason: SubmitBlock }
  | { readonly sent: false; readonly reason: "failed"; readonly error: string };

/** Observable snapshot (referentially stable until something changes). */
export interface ChatComposerState {
  readonly status: "idle" | "sending" | "error";
  readonly error: string | null;
  readonly canSend: boolean;
  readonly empty: boolean;
  readonly characters: number;
  readonly words: number;
  readonly mentions: number;
  readonly over: ChatOver;
  /** At least 90 % of a limit is used (show the counter). */
  readonly nearLimit: boolean;
  readonly attachments: readonly TrayItem[];
  /** The last draft write failed or the store is unavailable (the content is still in the editor). */
  readonly draftError: boolean;
}

/** Options of `createChatComposer`. */
export interface ChatComposerOptions {
  /** `enter`: Enter sends, ⇧↵ newline. `mod-enter`: ⌘/Ctrl+↵ sends, Enter is a newline (default for touch). */
  readonly submitOn?: "enter" | "mod-enter";
  /** Must resolve for the composer to clear; a rejection keeps content and shows the error. */
  readonly onSubmit: (message: ChatMessage) => Promise<void> | void;
  /** `edit`: Enter saves, Esc cancels, no draft. */
  readonly mode?: "compose" | "edit";
  readonly onCancel?: () => void;
  readonly limits?: ChatLimits;
  /** Per-conversation draft (`drafts` store, debounced, restored on creation, cleared on send). */
  readonly draft?: {
    readonly key: string;
    readonly store: KeyValueStore;
    readonly debounceMs?: number;
  };
  /** Attachments tray: uploads go through the host's `Uploader`; without one `addFiles` rejects everything. */
  readonly uploader?: Uploader;
  readonly transport?: Transport;
  /** `wait` (default): submit waits for running uploads. `block`: submit is refused while uploading. */
  readonly awaitUploads?: "wait" | "block";
  /** Host presence: at most one `true` per `typingThrottleMs`; `false` is never delayed. */
  readonly onTypingChange?: (typing: boolean) => void;
  readonly typingThrottleMs?: number;
  readonly disabled?: boolean;
  /**
   * When the composer starts listening to the editor: `immediate` (default, headless use) or `onSubscribe` (first
   * `subscribe()`, last unsubscribe detaches — what `useChatComposer` uses so a discarded StrictMode twin stays inert).
   */
  readonly attach?: "immediate" | "onSubscribe";
}
