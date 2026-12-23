import type { MuharrirEditor, NestedDocumentStore, PresetName } from "@muharrir/core";
import { CommentComposerPopoverGate } from "../comments/comment-popover-lazy.tsx";
import type { EditorComponents } from "../context/ui.ts";
import { TableResize } from "../geometry/table-resize-host.tsx";
import { DueChipClicks } from "../inline/due-chip-clicks.tsx";
import type { MentionDirectories } from "../inline/inline-menu.tsx";
import type { NestedFrames } from "../islands/islands.tsx";
import { IslandsGate } from "../islands/islands-lazy.tsx";
import {
  BlockHandleGate,
  BlockMenuGate,
  BubbleToolbarGate,
  CommandPaletteGate,
  InlineMenuGate,
  MediaControlsGate,
  MobileToolbarGate,
  ShortcutsDialogGate,
  SlashMenuGate,
  TableControlsGate,
  UrlPasteMenuGate,
  UrlPromptGate,
} from "../lazy/gates.tsx";
import { Notices } from "../notices/notices.tsx";
import { TableGripsGate } from "../tables/table-grips-lazy.tsx";

// module-state-ok: immutable lookup, never mutated
const MEDIA: readonly string[] = ["image", "video", "audio", "file"];

/** The editor's own floating parts, each of which a host can replace. */
// module-state-ok: immutable lookup, never mutated
const BUILT_IN = {
  CommandPalette: CommandPaletteGate,
  ShortcutsDialog: ShortcutsDialogGate,
  BubbleToolbar: BubbleToolbarGate,
  MobileToolbar: MobileToolbarGate,
  TableControls: TableControlsGate,
  MediaControls: MediaControlsGate,
  SlashMenu: SlashMenuGate,
  BlockHandle: BlockHandleGate,
  BlockMenu: BlockMenuGate,
};

/** Props of the floating parts around the editing surface. */
export interface EditorOverlaysProps {
  readonly editor: MuharrirEditor;
  readonly preset: PresetName;
  readonly mentions: MentionDirectories | undefined;
  readonly bubble: boolean;
  readonly mobile: boolean;
  readonly mobileForced: boolean;
  readonly palette: boolean;
  /** Show the editor's own notice toasts (`false`: the host shows them). */
  readonly notices: boolean;
  readonly blocks: boolean;
  /** The editor component itself, for nested editors (passed in to avoid an import cycle). */
  readonly islandChild: (props: never) => React.JSX.Element;
  readonly nestedStore: NestedDocumentStore | undefined;
  readonly nestedFrames: NestedFrames | undefined;
  readonly nestedMaxLive: number | undefined;
  /** The host's own parts. */
  readonly components?: EditorComponents | undefined;
}

/** Everything `<Editor>` floats over the surface (menus, popovers, toolbars, dialogs), each only when its feature exists. */
export function EditorOverlays({
  editor,
  preset,
  mentions,
  bubble,
  mobile,
  mobileForced,
  palette,
  notices,
  blocks,
  islandChild,
  nestedStore,
  nestedFrames,
  nestedMaxLive,
  components,
}: EditorOverlaysProps): React.JSX.Element {
  const has = (id: string): boolean => editor.features.has(id);
  const {
    CommandPalette,
    ShortcutsDialog,
    BubbleToolbar,
    MobileToolbar,
    TableControls,
    MediaControls,
    SlashMenu,
    BlockHandle,
    BlockMenu,
  } = { ...BUILT_IN, ...components };
  return (
    <>
      {has("island") || editor.islands.blocks().size > 0 ? (
        <IslandsGate
          Child={islandChild as never}
          store={nestedStore}
          frames={nestedFrames}
          maxLive={nestedMaxLive}
        />
      ) : null}
      {notices ? <Notices /> : null}
      {has("mention") || has("date") || has("emoji") || has("noteLink") ? (
        <InlineMenuGate {...(mentions ? { directories: mentions } : {})} />
      ) : null}
      {has("due") ? <DueChipClicks /> : null}
      {editor.comments.store ? <CommentComposerPopoverGate /> : null}
      {palette ? (
        <>
          <CommandPalette />
          <ShortcutsDialog />
        </>
      ) : null}
      {bubble && preset !== "none" ? <BubbleToolbar touch={mobile} /> : null}
      {mobile && preset !== "none" ? <MobileToolbar force={mobileForced} blocks={blocks} /> : null}
      {has("table") ? (
        <>
          <TableResize />
          {/* On touch the docked toolbar has the table's commands: never the same ones twice. */}
          {mobile && preset !== "none" ? null : <TableControls />}
          <TableGripsGate />
        </>
      ) : null}
      {has("embed") || has("bookmark") ? (
        <>
          <UrlPasteMenuGate />
          <UrlPromptGate />
        </>
      ) : null}
      {MEDIA.some(has) ? <MediaControls /> : null}
      {blocks ? (
        <>
          <SlashMenu />
          <BlockHandle />
          <BlockMenu />
        </>
      ) : null}
    </>
  );
}
