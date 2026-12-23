import type {
  EditorOptions,
  JSONObject,
  MuharrirEditor,
  NestedDocumentStore,
  PresetName,
} from "@muharrir/core";
import type { CSSProperties, ReactNode } from "react";
import { CatalogueContext, useCatalogue } from "../context/catalogue.ts";
import type { ThemeName } from "../context/editor-context.tsx";
import {
  EditorProvider,
  type FindShortcutPolicy,
  type NumeralSystem,
} from "../context/editor-provider.tsx";
import type {
  EditorClassNames,
  EditorComponents,
  EditorSlot,
  EditorSlots,
  EditorUI,
} from "../context/ui.ts";
import { type FontSources, FontSourcesStyle, FontsContext } from "../fonts/fonts.tsx";
import { useCoarsePointer } from "../hooks/use-coarse-pointer.ts";
import { useContentWarning } from "../hooks/use-content-warning.ts";
import { useCreateEditor } from "../hooks/use-create-editor.ts";
import { useHydrating } from "../hooks/use-hydrating.ts";
import { useUnsavedUploadsGuard } from "../hooks/use-unsaved-uploads.ts";
import type { MentionDirectories } from "../inline/inline-menu.tsx";
import type { NestedFrames } from "../islands/islands.tsx";
import { FindBarGate } from "../lazy/gates.tsx";
import { measureFile } from "../media/measure.ts";
import { RecoveryBanner, SafeModeBanner } from "../ui/banners.tsx";
import { EditorErrorBoundary } from "../ui/error-boundary.tsx";
import { StatusBar } from "../ui/status-bar.tsx";
import { useUnsyncedGuard } from "../ui/sync-status.tsx";
import { Toolbar } from "../ui/toolbar.tsx";
import type { ToolbarCustomItem, ToolbarToken } from "../ui/toolbar-items.ts";
import { UploadTray } from "../ui/upload-tray.tsx";
import { Watermark } from "../ui/watermark.tsx";
import { EditorContent } from "./editor-content.tsx";
import { EditorOverlays } from "./editor-overlays.tsx";
import { ShadowRoot } from "./shadow-root.tsx";

/** Props of {@link Editor}. */
export interface EditorProps extends Omit<EditorOptions, "element" | "preset"> {
  /** Which features are on to begin with: `inline`, `mini`, `chat`, `comment`, `article`, `blocks` (default), `document` or `none`. */
  readonly preset?: PresetName;
  /** Use an existing instance instead of creating one (then editor options are ignored). */
  readonly editor?: MuharrirEditor;
  /** Re-creates the editor when this changes (e.g. the document id). The content prop is read at creation only. */
  readonly documentKey?: string | number;
  /** `light`, `dark`, or `system` (default: the system). */
  readonly theme?: ThemeName;
  /** `true` (default for document-like presets) shows the fixed toolbar; pass items to customize; `false` hides it. */
  readonly toolbar?: boolean | readonly (ToolbarToken | ToolbarCustomItem)[];
  /** Selection toolbar (default: on for every preset that has formatting marks except `none`). */
  readonly bubble?: boolean;
  /** Block handle (drag, add, block menu) and the `/` menu. Default: on for every preset that has block structure. */
  readonly blocks?: boolean;
  /** Word and character counts under the text. Default: off. */
  readonly statusBar?: boolean;
  /**
   * Touch toolbar docked above the keyboard (`docs/internals/design-system.md §5.16`). `"auto"` (default) = on for a coarse pointer, where it
   * also replaces the selection toolbar and the fixed toolbar; `true` forces it (demos, desktop webviews).
   */
  readonly mobileToolbar?: boolean | "auto";
  /** Command palette (`Mod-Alt-k`) and shortcuts dialog (`Mod-Alt-h`). Default: on for presets with a toolbar or blocks. */
  readonly palette?: boolean;
  /**
   * The editor's own toasts for its notices (an upload refused, a paste trimmed). `false` leaves them to the host,
   * which listens with `editor.on("notice", …)` and shows them in its own style. Default: `true`.
   */
  readonly notices?: boolean;
  /**
   * Server rendering: `"content"` (default) renders the document as static HTML on the server and during hydration
   * (readable before any JS, no layout shift) and swaps in the live editor right after; `"none"` renders an empty
   * surface. Client-only renders are unaffected.
   */
  readonly ssr?: "content" | "none";
  /**
   * Render inside an open shadow root with these stylesheets (CSS text or constructed sheets); the host page's CSS
   * cannot reach the editor. Overlays mount inside the same tree.
   */
  readonly shadow?: { readonly styles: readonly (string | CSSStyleSheet)[] };
  /**
   * A repeating label over the document (compliance slot): shown while the editor is read-only unless
   * `watermarkWhen="always"`. A label and deterrent, not access control.
   */
  readonly watermark?: string;
  /** When the watermark shows. Default: `readonly`. */
  readonly watermarkWhen?: "readonly" | "always";
  /**
   * What `Mod-f` does inside the editor: `"override"` (default) opens the editor's find bar and suppresses the browser's;
   * `"native"` leaves it to the browser (which cannot see closed toggles or other hidden content); `"both"` opens the bar
   * and lets the browser's find open too. Outside the editor the browser's find is never touched.
   */
  readonly findShortcut?: FindShortcutPolicy;
  /** Digits of ordered-list markers: `"arab"` shows ١. ٢. ٣. without rewriting the stored text. Default `"latn"`. */
  readonly numerals?: NumeralSystem;
  /** Directories behind the `@` menu (people / pages). Dates and emoji need none. */
  readonly mentions?: MentionDirectories;
  /** `box` (default) draws a border around the editor; `none` leaves it out, for an editor that is part of your page. */
  readonly frame?: "box" | "none";
  /** Widest line of text. Default: `default`. */
  readonly width?: "narrow" | "default" | "wide" | "full";
  /** Class names for the root element. */
  readonly className?: string;
  /** Inline style of the root: for CSS custom-property carriers (`--muharrir-safe-*`, tokens), not layout. */
  readonly style?: CSSProperties;
  /** `reduce` zeroes the motion tokens even when the platform does not report the preference (webviews). */
  readonly motion?: "auto" | "reduce";
  /** Your own parts inside the editor, such as `<AIAssistant>` or `<CommentsPanel>`; they can use the editor hooks. */
  readonly children?: ReactNode;
  /** Add rows to the menus, take rows away, change their order. */
  readonly ui?: EditorUI;
  /** Your own controls inside the frame: above the toolbar, around the text, at the foot. */
  readonly slots?: EditorSlots;
  /** Your own components in place of the editor's parts. */
  readonly components?: EditorComponents;
  /** Class names for the parts (Tailwind and friends). */
  readonly classNames?: EditorClassNames;
  /**
   * Fonts for the ids you allowed in `features.fontFamily.families` (EC-MRK-11): each is registered with the
   * `FontFace` API (text shows in the `fallback` stack while the file loads), mapped to `[data-font="id"]` and listed
   * in the font menu. Without it a host id needs its own CSS.
   */
  readonly fonts?: FontSources;
  /**
   * Where the documents of reference-storage nested blocks (`defineNestedEditorBlock`) live. Without a store such
   * blocks show their "unavailable" placeholder.
   */
  readonly nestedStore?: NestedDocumentStore;
  /** Chrome around nested blocks, by block id (title bar, color, delete…). */
  readonly nestedFrames?: NestedFrames;
  /** Most lazy nested editors kept mounted at once (default 24); the least recently used idle ones turn static. */
  readonly nestedMaxLive?: number;
  /** Shortcut for `onChange={(change) => onJSON(change.getJSON())}`. */
  readonly onJSON?: (json: JSONObject) => void;
}

// module-state-ok: immutable lookup, never mutated
const TOOLBAR_PRESETS: ReadonlySet<string> = new Set(["article", "blocks", "document"]);

// module-state-ok: immutable lookup, never mutated
const BLOCK_PRESETS: ReadonlySet<string> = new Set(["article", "blocks", "document"]);

const slot = (content: EditorSlot | undefined, editor: MuharrirEditor): ReactNode =>
  typeof content === "function" ? content(editor) : content;

/**
 * The batteries-included editor: provider, fixed toolbar, selection toolbar, content, status bar.
 * Compose the parts yourself (`EditorProvider`, `Toolbar`, `EditorContent`…) for anything else.
 */
export function Editor({
  editor: provided,
  documentKey,
  theme,
  toolbar,
  bubble = true,
  blocks,
  statusBar = false,
  mobileToolbar = "auto",
  palette,
  notices = true,
  ssr = "content",
  shadow,
  mentions,
  watermark,
  watermarkWhen = "readonly",
  findShortcut,
  numerals,
  frame = "box",
  width = "default",
  className,
  style,
  motion = "auto",
  children,
  nestedStore,
  nestedFrames,
  nestedMaxLive,
  fonts,
  ui,
  slots,
  components,
  classNames,
  preset = "blocks",
  ...options
}: EditorProps): React.JSX.Element {
  // Images get their pixel size measured before upload (placeholder aspect ratio) unless the host supplies its own.
  const uploads = { measure: measureFile, ...options.uploads };
  const created = useCreateEditor({ ...options, uploads, preset }, [documentKey, preset, provided]);
  const editor = provided ?? created;
  useContentWarning(provided ? undefined : options.content, documentKey, options.logger);
  const inherited = useCatalogue();
  const catalogue = options.catalogue ?? inherited;
  useUnsavedUploadsGuard(editor);
  useUnsyncedGuard(editor);
  const hydrating = useHydrating();
  // Only while hydrating: a client-only render never pays for the extra serialization.
  const staticHtml = hydrating && ssr === "content" && !shadow ? editor.getHTML() : undefined;
  const coarse = useCoarsePointer(typeof window === "undefined" ? null : window);
  const mobile = mobileToolbar === true || (mobileToolbar === "auto" && coarse);
  // On touch the docked toolbar replaces the fixed one (unless the host asked for a toolbar explicitly).
  const showToolbar = toolbar ?? (TOOLBAR_PRESETS.has(preset) && !mobile);
  const showBlocks = blocks ?? BLOCK_PRESETS.has(preset);
  const Part = { Toolbar, StatusBar, FindBar: FindBarGate, ...components };
  const tree = (
    <EditorErrorBoundary
      labels={{ title: editor.t.t("error.title"), retry: editor.t.t("error.retry") }}
    >
      <EditorProvider
        editor={editor}
        {...(theme ? { theme } : {})}
        {...(findShortcut ? { findShortcut } : {})}
        {...(numerals ? { numerals } : {})}
        ui={ui}
        classNames={classNames}
        className={className}
        {...(style ? { style } : {})}
        {...(motion === "reduce" ? { "data-muharrir-motion": "reduce" } : {})}
      >
        <div
          className={["muharrir-editor", classNames?.editor].filter(Boolean).join(" ")}
          data-preset={preset}
          data-frame={frame}
          data-width={width}
        >
          {slot(slots?.header, editor)}
          <SafeModeBanner />
          <RecoveryBanner />
          {showToolbar ? (
            <Part.Toolbar {...(typeof showToolbar === "object" ? { items: showToolbar } : {})} />
          ) : null}
          <Part.FindBar />
          {fonts ? <FontSourcesStyle fonts={fonts} /> : null}
          {slot(slots?.beforeContent, editor)}
          <EditorContent editor={editor} staticHtml={staticHtml} />
          {slot(slots?.afterContent, editor)}
          {editor.uploads.enabled ? <UploadTray /> : null}
          {statusBar ? <Part.StatusBar /> : null}
          {watermark ? <Watermark text={watermark} when={watermarkWhen} /> : null}
          {children}
          {slot(slots?.footer, editor)}
        </div>
        <EditorOverlays
          editor={editor}
          preset={preset}
          mentions={mentions}
          bubble={bubble}
          mobile={mobile}
          mobileForced={mobileToolbar === true}
          palette={palette ?? (showBlocks || showToolbar !== false)}
          notices={notices}
          blocks={showBlocks}
          islandChild={Editor}
          nestedStore={nestedStore}
          nestedFrames={nestedFrames}
          nestedMaxLive={nestedMaxLive}
          components={components}
        />
      </EditorProvider>
    </EditorErrorBoundary>
  );
  const withFonts = fonts ? (
    <FontsContext.Provider value={fonts}>{tree}</FontsContext.Provider>
  ) : (
    tree
  );
  const root = shadow ? <ShadowRoot styles={shadow.styles}>{withFonts}</ShadowRoot> : withFonts;
  // Nested editors (islands) and anything else below inherit the catalogue.
  return catalogue ? (
    <CatalogueContext.Provider value={catalogue}>{root}</CatalogueContext.Provider>
  ) : (
    root
  );
}
