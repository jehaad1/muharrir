import {
  type ComponentProps,
  type ComponentType,
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { BlockHandle } from "../blocks/block-handle.tsx";
import type { CommandPalette } from "../commands/command-palette.tsx";
import type { ShortcutsDialog } from "../commands/shortcuts-dialog.tsx";
import { useEditorContext } from "../context/editor-context.tsx";
import type { DuePopoverProps } from "../inline/due-popover.tsx";
import type { InlineMenu } from "../inline/inline-menu.tsx";
import type { BubbleToolbar } from "../ui/bubble-toolbar.tsx";
import type { LinkPopover } from "../ui/link-popover.tsx";
import type { MobileToolbar } from "../ui/mobile-toolbar.tsx";
import { matchesShortcut } from "../ui/shortcut.ts";
import type { Paste, UrlPasteMenuProps } from "../ui/url-tools.tsx";

/**
 * Code-split gates for UI that appears only after a user action (menus, palettes, floating controls). Each one loads
 * its chunk the first time `<Editor>` renders it and shows nothing meanwhile: the editor owns the state they render
 * (`editor.trigger`, the block-menu context, selection), so a late mount misses nothing. The real components stay
 * exported from the package for custom UIs; only `<Editor>` itself goes through the gates, so a consumer who uses
 * `<Editor>` downloads the code on demand instead of up front.
 */
const never = (): (() => void) => () => undefined;
/** `false` while rendering on the server and during hydration, `true` afterward (`renderToString` cannot suspend). */
const useClient = (): boolean =>
  useSyncExternalStore(
    never,
    () => true,
    () => false,
  );

function gate<P extends object>(
  load: () => Promise<ComponentType<P>>,
  fallback: React.ReactNode = null,
): ComponentType<P> {
  const Lazy = lazy(async () => ({ default: await load() }));
  return function Gate(props: P): React.JSX.Element {
    if (!useClient()) return <>{fallback}</>;
    return (
      <Suspense fallback={fallback}>
        <Lazy {...props} />
      </Suspense>
    );
  };
}

/**
 * `true` once `chord` was pressed inside the editor. A dialog gate listens from its first render, so a press that
 * arrives before the chunk has loaded still opens the dialog (`initialOpen`) instead of being lost.
 */
function useChordPressed(chord: string): boolean {
  const { rootRef } = useEditorContext();
  const [pressed, setPressed] = useState(false);
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const onKey = (e: KeyboardEvent): void => {
      if (matchesShortcut(e, chord)) setPressed(true);
    };
    root.addEventListener("keydown", onKey);
    return () => root.removeEventListener("keydown", onKey);
  }, [rootRef, chord]);
  return pressed;
}

const PaletteImpl = gate<ComponentProps<typeof CommandPalette>>(() =>
  import("../commands/command-palette.tsx").then((m) => m.CommandPalette),
);
const ShortcutsImpl = gate<ComponentProps<typeof ShortcutsDialog>>(() =>
  import("../commands/shortcuts-dialog.tsx").then((m) => m.ShortcutsDialog),
);

/** Stand-in for a toolbar control that is still loading: same size, inert, invisible to assistive technology. */
const placeholder = <span className="muharrir-btn" data-icon-only="" aria-hidden="true" />;

/** Lazy gate of `BlockMenu` (loads its chunk on first render; nothing on the server). */
export const BlockMenuGate: ComponentType = gate(() =>
  import("../blocks/block-menu.tsx").then((m) => m.BlockMenu),
);
/** Lazy gate of `SlashMenu` (loads its chunk on first render; nothing on the server). */
export const SlashMenuGate: ComponentType = gate(() =>
  import("../blocks/slash-menu.tsx").then((m) => m.SlashMenu),
);
/** Lazy gate of `CommandPalette` (loads its chunk on first render; a chord pressed meanwhile still opens it). */
export function CommandPaletteGate(
  props: ComponentProps<typeof CommandPalette>,
): React.JSX.Element {
  const pressed = useChordPressed(props.shortcut ?? "Mod-Alt-k");
  return <PaletteImpl {...props} initialOpen={props.initialOpen === true || pressed} />;
}
/** Lazy gate of `ShortcutsDialog` (loads its chunk on first render; a chord pressed meanwhile still opens it). */
export function ShortcutsDialogGate(
  props: ComponentProps<typeof ShortcutsDialog>,
): React.JSX.Element {
  const pressed = useChordPressed(props.shortcut ?? "Mod-Alt-h");
  return <ShortcutsImpl {...props} initialOpen={props.initialOpen === true || pressed} />;
}
/** Lazy gate of `InlineMenu` (loads its chunk on first render; nothing on the server). */
export const InlineMenuGate: ComponentType<ComponentProps<typeof InlineMenu>> = gate(() =>
  import("../inline/inline-menu.tsx").then((m) => m.InlineMenu),
);
/** Lazy gate of `DuePopover` (a due chip's date popover; its chunk loads on the first click on a chip). */
export const DuePopoverGate: ComponentType<DuePopoverProps> = gate(() =>
  import("../inline/due-popover.tsx").then((m) => m.DuePopover),
);
/** Lazy gate of `MediaControls` (loads its chunk on first render; nothing on the server). */
export const MediaControlsGate: ComponentType = gate(() =>
  import("../ui/media-controls.tsx").then((m) => m.MediaControls),
);
/** Lazy gate of `TableControls` (loads its chunk on first render; nothing on the server). */
export const TableControlsGate: ComponentType = gate(() =>
  import("../ui/table-controls.tsx").then((m) => m.TableControls),
);
const UrlPasteMenuImpl = gate<UrlPasteMenuProps>(() =>
  import("../ui/url-tools.tsx").then((m) => m.UrlPasteMenu),
);
/**
 * Lazy gate of `UrlPasteMenu`. The menu is driven by the `urlPaste` *event*, which is gone if it fires before the chunk
 * has loaded, so the gate listens from its first render and hands the paste over (`initial`).
 */
export function UrlPasteMenuGate(): React.JSX.Element {
  const { editor } = useEditorContext();
  const [early, setEarly] = useState<Paste | null>(null);
  useEffect(
    () =>
      editor.on("urlPaste", (e) => {
        setEarly((prev) => prev ?? e);
      }),
    [editor],
  );
  return <UrlPasteMenuImpl initial={early} />;
}
/** Lazy gate of `UrlPrompt` (loads its chunk on first render; nothing on the server). */
export const UrlPromptGate: ComponentType = gate(() =>
  import("../ui/url-tools.tsx").then((m) => m.UrlPrompt),
);
/** Lazy gate of `FindBar` (loads its chunk on first render; nothing on the server). */
export const FindBarGate: ComponentType = gate(() =>
  import("../find/find-bar.tsx").then((m) => m.FindBar),
);
/** Lazy gate of `MobileToolbar` (loads its chunk on first render; nothing on the server). */
export const MobileToolbarGate: ComponentType<ComponentProps<typeof MobileToolbar>> = gate(() =>
  import("../ui/mobile-toolbar.tsx").then((m) => m.MobileToolbar),
);
/** Lazy gate of `ColorMenu` (loads its chunk on first render; nothing on the server). */
export const ColorMenuGate: ComponentType<{ readonly tabIndex?: number }> = gate(
  () => import("../ui/text-style-menus.tsx").then((m) => m.ColorMenu),
  placeholder,
);
/** Lazy gate of `HighlightMenu` (loads the text-style chunk on first render; nothing on the server). */
export const HighlightMenuGate: ComponentType<{ readonly tabIndex?: number }> = gate(
  () => import("../ui/text-style-menus.tsx").then((m) => m.HighlightMenu),
  placeholder,
);
/** Lazy gate of `FontSizeMenu` (loads its chunk on first render; nothing on the server). */
export const FontSizeMenuGate: ComponentType<{ readonly tabIndex?: number }> = gate(
  () => import("../ui/text-style-menus.tsx").then((m) => m.FontSizeMenu),
  placeholder,
);
/** Lazy gate of `FontFamilyMenu` (loads its chunk on first render; nothing on the server). */
export const FontFamilyMenuGate: ComponentType<{ readonly tabIndex?: number }> = gate(
  () => import("../ui/text-style-menus.tsx").then((m) => m.FontFamilyMenu),
  placeholder,
);

const BlockHandleImpl = gate<ComponentProps<typeof BlockHandle>>(() =>
  import("../blocks/block-handle.tsx").then((m) => m.BlockHandle),
);
/**
 * Lazy gate of `BlockHandle` (drag handle and "+" in the margin; loads its chunk on first render). It remembers the
 * pointer while the chunk loads, so a hover that happened before the handle existed still shows it on arrival.
 */
export function BlockHandleGate(): React.JSX.Element {
  const { rootRef } = useEditorContext();
  const seed = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const onMove = (e: PointerEvent): void => {
      seed.current = e.pointerType === "touch" ? null : { x: e.clientX, y: e.clientY };
    };
    const onLeave = (): void => {
      seed.current = null;
    };
    root.addEventListener("pointermove", onMove);
    root.addEventListener("pointerleave", onLeave);
    return () => {
      root.removeEventListener("pointermove", onMove);
      root.removeEventListener("pointerleave", onLeave);
    };
  }, [rootRef]);
  return <BlockHandleImpl seed={seed} />;
}
/** Lazy gate of `LinkPopover` (the address editor; loads its chunk after the editor mounts, not with its first paint). */
export const LinkPopoverGate: ComponentType<ComponentProps<typeof LinkPopover>> = gate(() =>
  import("../ui/link-popover.tsx").then((m) => m.LinkPopover),
);
/** Lazy gate of `BubbleToolbar` (the selection toolbar; loads its chunk on first render). */
export const BubbleToolbarGate: ComponentType<ComponentProps<typeof BubbleToolbar>> = gate(() =>
  import("../ui/bubble-toolbar.tsx").then((m) => m.BubbleToolbar),
);
