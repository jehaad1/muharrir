import type { MuharrirEditor } from "@muharrir/core";
import {
  type HTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { currentBlockId } from "../blocks/caret-block.ts";
import {
  mirrorHostEnvironment,
  type PortalHost,
  raisePortalHost,
  resolvePortalHost,
} from "../geometry/portal-host.ts";
import { useEditorState } from "../hooks/use-editor-state.ts";
import { LinkPopoverGate } from "../lazy/gates.tsx";
import { EditorContext, type EditorContextValue, type ThemeName } from "./editor-context.tsx";
import { usePressFocus } from "./press-focus.ts";
import type { EditorClassNames, EditorUI } from "./ui.ts";

/**
 * What `Mod-f` does inside the editor (see `Editor`'s `findShortcut`).
 *
 * @example
 * <Editor findShortcut="both" />
 * @since 1.0.0
 */
export type FindShortcutPolicy = "override" | "native" | "both";

/**
 * Digits used by ordered-list markers: `"latn"` (default) or `"arab"` (Arabic-Indic ٠١٢…). Display only; the stored text
 * is never rewritten (`docs/internals/edge-cases.md` EC-LST-11, EC-LOC-08).
 */
export type NumeralSystem = "latn" | "arab";

/** Props of {@link EditorProvider}. */
export interface EditorProviderProps
  extends Omit<HTMLAttributes<HTMLDivElement>, "dir" | "children"> {
  readonly editor: MuharrirEditor;
  /** `system` follows `prefers-color-scheme`. */
  readonly theme?: ThemeName;
  /** Override the direction (default: the editor's locale/`dir` option). */
  readonly dir?: "ltr" | "rtl";
  /** `Mod-f` inside the editor: our find bar only (default), the browser's only, or both. */
  readonly findShortcut?: FindShortcutPolicy;
  /** Digits of ordered-list markers (default `"latn"`). */
  readonly numerals?: NumeralSystem;
  /** Rows the host adds to, or takes from, the menus. */
  readonly ui?: EditorUI | undefined;
  /** The host's class names for the parts. */
  readonly classNames?: EditorClassNames | undefined;
  readonly children?: ReactNode;
}

/**
 * Root of every Muharrir UI: carries theme and direction (`.muharrir-root`), resolves the overlay host and owns the link
 * popover (opened by `Mod-k` or any UI part through `openLink()`).
 * @example
 * ```tsx
 * import { EditorContent, EditorProvider, Toolbar, useCreateEditor } from "@muharrir/react";
 *
 * export function Composed() {
 *   const editor = useCreateEditor({ preset: "article" });
 *   return (
 *     <EditorProvider editor={editor} theme="system">
 *       <Toolbar />
 *       <EditorContent editor={editor} />
 *     </EditorProvider>
 *   );
 * }
 * ```
 */
export function EditorProvider({
  editor,
  theme = "system",
  dir,
  findShortcut = "override",
  numerals = "latn",
  ui,
  classNames,
  className,
  children,
  onKeyDownCapture,
  onMouseDown,
  onClickCapture,
  ...rest
}: EditorProviderProps): React.JSX.Element {
  const rootRef = useRef<HTMLDivElement>(null);
  const press = usePressFocus({
    ...(onMouseDown ? { onMouseDown } : {}),
    ...(onClickCapture ? { onClickCapture } : {}),
  });
  const hostRef = useRef<PortalHost | null>(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [blockMenu, setBlockMenu] = useState<EditorContextValue["blockMenu"]>(null);
  const [message, setMessage] = useState("");
  const announceTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const effectiveDir = dir ?? editor.dir;
  // Every number the editor writes (find counts, plural messages) uses the host's digits, like the list markers. Set
  // during render, before children read it; idempotent, so a repeated render changes nothing.
  editor.t.setDigits(numerals);

  const portalHost = useCallback(
    (root: HTMLElement): PortalHost => {
      if (!hostRef.current?.element.isConnected) hostRef.current = resolvePortalHost(root);
      const el = hostRef.current.element;
      el.setAttribute("dir", effectiveDir);
      mirrorHostEnvironment(root, el);
      raisePortalHost(hostRef.current);
      if (theme === "system") el.removeAttribute("data-muharrir-theme");
      else el.setAttribute("data-muharrir-theme", theme);
      return hostRef.current;
    },
    [effectiveDir, theme],
  );
  // The root's inline environment (safe area, motion) can change after the host exists (rotation): keep it in sync.
  useEffect(() => {
    const root = rootRef.current;
    const host = hostRef.current?.element;
    if (root && host) mirrorHostEnvironment(root, host);
  });
  useEffect(
    () => () => {
      hostRef.current?.element.remove();
      hostRef.current = null;
    },
    [],
  );

  const hasLink = editor.features.has("link");
  const openLink = useCallback(() => {
    if (hasLink && editor.isEditable) setLinkOpen(true);
  }, [editor, hasLink]);
  const announce = useCallback((text: string) => {
    // Clear first so repeating the same message is announced again.
    setMessage("");
    clearTimeout(announceTimer.current);
    announceTimer.current = setTimeout(() => setMessage(text), 30);
  }, []);
  useEffect(() => () => clearTimeout(announceTimer.current), []);
  // Switching to a non-editing mode closes popovers that edit (EC-MOD-01); the selection is untouched.
  const editable = useEditorState(editor, (e) => e.isEditable, Object.is);
  useEffect(() => {
    if (editable) return;
    setLinkOpen(false);
    setBlockMenu(null);
  }, [editable]);
  // Commands that want their outcome spoken (keyboard block moves…) raise `announce`; nothing is shown.
  useEffect(() => editor.on("announce", (e) => announce(e.message)), [editor, announce]);
  const openFind = useCallback(() => setFindOpen(true), []);
  const closeFind = useCallback(() => {
    setFindOpen(false);
    editor.search.clear();
  }, [editor]);
  const openBlockMenu = useCallback(
    (id: string) => {
      const anchor = rootRef.current?.querySelector(`[data-id="${CSS.escape(id)}"]`);
      if (anchor && editor.isEditable) setBlockMenu({ id, anchor });
    },
    [editor],
  );
  const closeBlockMenu = useCallback(() => setBlockMenu(null), []);
  const value = useMemo<EditorContextValue>(
    () => ({
      editor,
      theme,
      dir: effectiveDir,
      rootRef,
      portalHost,
      openLink,
      linkOpen,
      announce,
      findOpen,
      openFind,
      closeFind,
      blockMenu,
      openBlockMenu,
      closeBlockMenu,
      ui,
      classNames,
    }),
    [
      editor,
      theme,
      effectiveDir,
      portalHost,
      openLink,
      linkOpen,
      announce,
      findOpen,
      openFind,
      closeFind,
      blockMenu,
      openBlockMenu,
      closeBlockMenu,
      ui,
      classNames,
    ],
  );

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    onKeyDownCapture?.(e);
    if (e.defaultPrevented) return;
    const mod = e.ctrlKey || e.metaKey;
    if (
      mod &&
      !e.shiftKey &&
      !e.altKey &&
      e.key.toLowerCase() === "f" &&
      editor.isFocused &&
      editor.search.available &&
      findShortcut !== "native"
    ) {
      if (findShortcut === "override") e.preventDefault();
      openFind();
      return;
    }
    if (mod && !e.shiftKey && !e.altKey && e.key === "/" && editor.isFocused && editor.isEditable) {
      const id = currentBlockId(editor);
      if (id) {
        e.preventDefault();
        openBlockMenu(id);
      }
      return;
    }
    if (
      (e.ctrlKey || e.metaKey) &&
      !e.shiftKey &&
      !e.altKey &&
      e.key.toLowerCase() === "k" &&
      hasLink &&
      editor.isFocused
    ) {
      e.preventDefault();
      openLink();
    }
  };

  return (
    <EditorContext.Provider value={value}>
      <div
        ref={rootRef}
        className={["muharrir-root", classNames?.root, className].filter(Boolean).join(" ")}
        dir={effectiveDir}
        {...(theme === "system" ? {} : { "data-muharrir-theme": theme })}
        {...(numerals === "arab" ? { "data-muharrir-numerals": "arab" } : {})}
        onKeyDownCapture={onKeyDown}
        {...press}
        {...rest}
      >
        {children}
        {hasLink ? <LinkPopoverGate open={linkOpen} onClose={() => setLinkOpen(false)} /> : null}
        <div className="muharrir-sr-only" role="status" aria-live="polite">
          {message}
        </div>
      </div>
    </EditorContext.Provider>
  );
}
