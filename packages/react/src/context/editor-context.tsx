import type { MuharrirEditor } from "@muharrir/core";
import { type Context, createContext, useContext } from "react";
import type { PortalHost } from "../geometry/portal-host.ts";
import type { EditorClassNames, EditorUI } from "./ui.ts";

/** Theme selection: explicit or following the OS. */
export type ThemeName = "light" | "dark" | "system";

/** What UI parts read from the surrounding provider. */
export interface EditorContextValue {
  readonly editor: MuharrirEditor;
  readonly theme: ThemeName;
  readonly dir: "ltr" | "rtl";
  /** The element carrying `.muharrir-root` (theme tokens, direction). */
  readonly rootRef: React.RefObject<HTMLElement | null>;
  /** Lazily resolved overlay host (never inside a transformed/zoomed ancestor). */
  portalHost(root: HTMLElement): PortalHost;
  /** Open the link editor at the current selection (no-op without the link feature or when read-only). */
  openLink(): void;
  /** The link popover is open (the selection toolbar stays visible while it is). */
  readonly linkOpen: boolean;
  /** Announce a message to assistive technology (polite live region). */
  announce(message: string): void;
  /** The find bar is open (`Mod-f`). */
  readonly findOpen: boolean;
  openFind(): void;
  closeFind(): void;
  /** The block menu: the block it is for (its id) and the element it anchors to. */
  readonly blockMenu: { readonly id: string; readonly anchor: Element } | null;
  openBlockMenu(id: string): void;
  closeBlockMenu(): void;
  /** What the host changed in the menus (`<Editor ui>`). */
  readonly ui?: EditorUI | undefined;
  /** The host's class names for the parts (`<Editor classNames>`). */
  readonly classNames?: EditorClassNames | undefined;
}

/** React context carrying the editor and presentation settings. */
export const EditorContext: Context<EditorContextValue | null> =
  createContext<EditorContextValue | null>(null);

/** The surrounding editor context; throws a helpful error outside `<EditorProvider>`. */
export function useEditorContext(): EditorContextValue {
  const ctx = useContext(EditorContext);
  if (!ctx)
    throw new Error("Muharrir UI components must be rendered inside <EditorProvider> or <Editor>.");
  return ctx;
}

/**
 * The editor instance.
 * @example
 * ```tsx
 * import { useEditor } from "@muharrir/react";
 *
 * export function Clear() {
 *   const editor = useEditor();
 *   return <button type="button" onClick={() => editor.commands.toggleBold()}>Bold</button>;
 * }
 * ```
 */
export function useEditor(): MuharrirEditor {
  return useEditorContext().editor;
}

/**
 * Typed translator of the editor's locale.
 * @example
 * ```tsx
 * import { useT } from "@muharrir/react";
 *
 * export const Save = () => <button type="button">{useT().t("mark.bold")}</button>;
 * ```
 */
export function useT(): MuharrirEditor["t"] {
  return useEditorContext().editor.t;
}
