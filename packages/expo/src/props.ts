import type {
  ChangeSource,
  EditorMode,
  FeaturesConfig,
  JSONObject,
  JSONValue,
  PresetName,
  SignedUpload,
  UploadMeta,
} from "@muharrir/core";

/** A person or page offered by the `@` menu (JSON-safe). */
export interface DomMentionRef {
  readonly id: string;
  readonly label: string;
  readonly href?: string;
}

/** What the webview tells the native side about a change (the document itself is the first argument). */
export interface DomChangeMeta {
  readonly version: number;
  readonly source: ChangeSource;
  readonly dirty: boolean;
}

/** A curated, serializable event (`ready`, `focus`, `blur`, `snapshot`, `upload`, `notice`, `error`). */
export interface DomEvent {
  readonly name: string;
  readonly payload: JSONValue;
}

/** Notch / home-indicator insets in CSS px (webviews do not always know the native safe area). */
export interface DomSafeArea {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

/**
 * Props of the Expo DOM editor (`docs/internals/platforms.md §4`, `docs/internals/api.md §8`). Everything here crosses the native ↔ webview bridge:
 * values are JSON, functions are **async native actions** (their results are promises, never streams).
 */
export interface DomEditorProps {
  readonly preset?: PresetName;
  readonly features?: FeaturesConfig;
  readonly locale?: string;
  readonly dir?: "auto" | "ltr" | "rtl";
  readonly theme?: "light" | "dark" | "system";
  /** Can change at any time (a native "read / write" switch). */
  readonly mode?: EditorMode;
  /** The document (read when `documentKey` changes; later changes go through the handle's `setContent`). */
  readonly content?: JSONObject;
  /** Swap documents without remounting the webview (boot cost is paid once). */
  readonly documentKey?: string;
  readonly placeholder?: string;
  /** Fixed toolbar above the content (default off: the docked MobileToolbar is the touch UI). */
  readonly toolbar?: boolean;
  /** Docked toolbar above the keyboard (default on). */
  readonly mobileToolbar?: boolean;
  readonly safeArea?: DomSafeArea;
  /** From `AccessibilityInfo.isReduceMotionEnabled()`. */
  readonly reducedMotion?: boolean;
  /** Expo's own `dom` props (`matchContents`, …): consumed by the native wrapper, ignored in the webview. */
  readonly dom?: Readonly<Record<string, JSONValue>>;

  // ── Native actions (async, JSON in / JSON out) ──
  /** Debounced document changes. Never blocks typing; a rejection is reported as an `error` event. */
  readonly onChange?: (json: JSONObject, meta: DomChangeMeta) => Promise<void> | void;
  /** Step one of the two-step upload; the PUT itself runs in the webview (real progress events). */
  readonly signUpload?: (meta: UploadMeta) => Promise<SignedUpload>;
  readonly searchUsers?: (query: string) => Promise<readonly DomMentionRef[]>;
  readonly searchPages?: (query: string) => Promise<readonly DomMentionRef[]>;
  /** A fresh short-lived token for proxy calls the webview makes itself (AI). */
  readonly getAuthToken?: () => Promise<string | null>;
  readonly onEvent?: (event: DomEvent) => Promise<void> | void;
}

/** The block to insert through the handle (JSON only). */
export interface DomBlockInput {
  readonly type: string;
  readonly attrs?: JSONObject;
  readonly text?: string;
  readonly content?: readonly JSONObject[];
}

/**
 * The imperative handle (`useDOMImperativeHandle`): JSON arguments in, `void` out. Results flow back through
 * `onChange` / `onEvent` (`requestSnapshot` answers with a `snapshot` event).
 */
export interface DomEditorHandle {
  focus(where?: "start" | "end"): void;
  blur(): void;
  setContent(json: JSONObject): void;
  insertBlock(input: DomBlockInput): void;
  runCommand(name: string, args?: readonly JSONValue[]): void;
  requestSnapshot(requestId: string): void;
}
