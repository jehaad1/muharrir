/** Package version marker (kept in sync by Changesets). */
export const VERSION: string = "1.1.0";

export {
  availableItems,
  BLOCK_ITEMS,
  type BlockGroup,
  type BlockItem,
  filterItems,
  groupItems,
  labelOf,
} from "./blocks/catalog.ts";
export { type DragSession, startBlockDrag } from "./blocks/drag-engine.ts";
// Types of the components that differ per entry (the components themselves are exported by `index.ts` / `lean.ts`).
export type { ChatComposerProps } from "./chat/chat-composer.tsx";
export type { UseChatComposer, UseChatComposerOptions } from "./chat/use-chat-composer.ts";
export type { CommandPaletteProps } from "./commands/command-palette.tsx";
export {
  buildCommands,
  type CommandContext,
  type CommandGroup,
  type CommandItem,
  filterCommands,
} from "./commands/commands.ts";
export type { ShortcutsDialogProps } from "./commands/shortcuts-dialog.tsx";
export {
  CommentComposer,
  type CommentComposerProps,
} from "./comments/comment-composer.tsx";
export { CommentComposerPopoverGate as CommentComposerPopover } from "./comments/comment-popover-lazy.tsx";
export { CommentsPanel, type CommentsPanelProps } from "./comments/comments-panel.tsx";
export { ThreadCard, type ThreadCardProps, type UserLookup } from "./comments/thread-card.tsx";
export { useAnchoredThreads, useThreads } from "./comments/use-comments.ts";
export type { ContentProps } from "./components/content.tsx";
export type { EditorProps } from "./components/editor.tsx";
export { EditorContent, type EditorContentProps } from "./components/editor-content.tsx";
export { ShadowRoot, type ShadowRootProps } from "./components/shadow-root.tsx";
export { CatalogueContext, useCatalogue } from "./context/catalogue.ts";
export {
  EditorContext,
  type EditorContextValue,
  type ThemeName,
  useEditor,
  useEditorContext,
  useT,
} from "./context/editor-context.tsx";
export {
  EditorProvider,
  type EditorProviderProps,
  type FindShortcutPolicy,
  type NumeralSystem,
} from "./context/editor-provider.tsx";
export { ImportersContext, useImporters } from "./context/importers.ts";
export { LocalesContext, useLocales } from "./context/locales.ts";
export { ServicesContext, useServices } from "./context/services.ts";
export type {
  EditorClassNames,
  EditorComponents,
  EditorSlot,
  EditorSlots,
  EditorUI,
  HostBlockAction,
  HostBlockItem,
} from "./context/ui.ts";
export type { FontSource, FontSources } from "./fonts/fonts.tsx";
export { FontsContext, useFonts } from "./fonts/fonts.tsx";
export {
  type Anchored,
  type AnchoredOptions,
  activeElementOf,
  autoscrollStep,
  createPositionService,
  createViewportStore,
  eventPassesThrough,
  findOffendingAncestor,
  mirrorHostEnvironment,
  NO_VIEWPORT,
  offendingReason,
  type PortalHost,
  type PortalOptions,
  type PortalStrategy,
  type PositionService,
  readViewport,
  rectOf,
  resolvePortalHost,
  rootOf,
  scrollParent,
  useAnchored,
  useBlockSize,
  useViewport,
  type ViewLike,
  type ViewportRect,
  type ViewportState,
} from "./geometry/index.ts";
export { useCoarsePointer } from "./hooks/use-coarse-pointer.ts";
export { type DraftHandle, type UseDraftOptions, useDraft } from "./hooks/use-draft.ts";
export {
  shallowEqual,
  useActiveState,
  useEditorState,
  useFocused,
} from "./hooks/use-editor-state.ts";
export {
  browserConnectivity,
  type OutboxHandle,
  type UseOutboxOptions,
  useOutbox,
} from "./hooks/use-outbox.ts";
export type { UseScratchEditorOptions } from "./hooks/use-scratch-editor.ts";
export type {
  MentionDirectories,
  MentionDirectory,
  MentionRef,
  NoteLinkDirectory,
  NoteLinkRef,
} from "./inline/inline-menu.tsx";
export type {
  ChildEditor,
  ChildEditorProps,
  NestedFrame,
  NestedFrameProps,
  NestedFrames,
} from "./islands/islands.tsx";
// The public `Islands` is the lazy gate: the nested-editor layer is a separate chunk (see islands-lazy.tsx).
export { IslandsGate as Islands } from "./islands/islands-lazy.tsx";
export {
  type Reference,
  type ReferenceState,
  titleOf,
  useReferenceDocument,
} from "./islands/reference.ts";
// Loaded on demand (code-split): the real components live in their own chunks, so `<Editor>` users do not pay for
// them up front. Same names and props as before.
export {
  BlockHandleGate as BlockHandle,
  BlockMenuGate as BlockMenu,
  BubbleToolbarGate as BubbleToolbar,
  CommandPaletteGate as CommandPalette,
  FindBarGate as FindBar,
  InlineMenuGate as InlineMenu,
  MediaControlsGate as MediaControls,
  MobileToolbarGate as MobileToolbar,
  ShortcutsDialogGate as ShortcutsDialog,
  SlashMenuGate as SlashMenu,
} from "./lazy/gates.tsx";
export type { LazyEditorProps } from "./lazy/lazy-editor.tsx";
export { measureFile } from "./media/measure.ts";
export type { NestedEditorViewProps } from "./nested/nested-editor-view.tsx";
export type {
  NestedEditor,
  NestedEditorOptions,
  NestedExit,
  NestedLazy,
} from "./nested/use-nested-editor.ts";
export { Notices } from "./notices/notices.tsx";
export {
  type EdgeDrag,
  type EdgeDragOptions,
  MAX_ADD,
  useEdgeDrag,
} from "./tables/use-edge-drag.ts";
export { RecoveryBanner, SafeModeBanner } from "./ui/banners.tsx";
export { BlockErrorBoundary, type BlockErrorBoundaryProps } from "./ui/block-error-boundary.tsx";
export type { BubbleToolbarProps } from "./ui/bubble-toolbar.tsx";
export { EditorErrorBoundary, type EditorErrorBoundaryProps } from "./ui/error-boundary.tsx";
export { HeadingMenu } from "./ui/heading-menu.tsx";
export { ICON_PATHS, Icon, type IconName, type IconProps } from "./ui/icons.tsx";
export { LinkPopover, type LinkPopoverProps } from "./ui/link-popover.tsx";
export type { MenuEntry, MenuHeading, MenuSeparator, MenuSwatches } from "./ui/menu.tsx";
export { Menu, type MenuItemSpec, type MenuProps } from "./ui/menu.tsx";
export { type MobileContext, mobileContext } from "./ui/mobile-context.ts";
export type { MobileToolbarProps } from "./ui/mobile-toolbar.tsx";
export { Modal, type ModalProps } from "./ui/modal.tsx";
export { Overlay, type OverlayProps } from "./ui/overlay.tsx";
export { Popover } from "./ui/popover.tsx";
export {
  Button,
  type ButtonProps,
  IconButton,
  type IconButtonProps,
  Separator,
} from "./ui/primitives.tsx";
export { Sheet, type SheetProps } from "./ui/sheet.tsx";
export { formatShortcut, isApplePlatform, matchesShortcut } from "./ui/shortcut.ts";
export { countText, StatusBar, useCounts } from "./ui/status-bar.tsx";
export { SyncStatusIndicator, useSyncStatus, useUnsyncedGuard } from "./ui/sync-status.tsx";
export { Toolbar, type ToolbarProps } from "./ui/toolbar.tsx";
export {
  defaultToolbar,
  TOOLBAR_ITEMS,
  type ToolbarCustomItem,
  type ToolbarItemId,
  type ToolbarItemSpec,
  type ToolbarToken,
} from "./ui/toolbar-items.ts";
export { Tooltip, type TooltipProps } from "./ui/tooltip.tsx";
export { UploadTray } from "./ui/upload-tray.tsx";
export { Watermark, type WatermarkProps } from "./ui/watermark.tsx";
export { VersionHistory, type VersionHistoryProps } from "./versions/version-history.tsx";
