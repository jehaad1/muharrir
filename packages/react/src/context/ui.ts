import type { BlockId, MuharrirEditor } from "@muharrir/core";
import type { ComponentProps, ComponentType, ReactNode } from "react";
import type { BlockGroup, BlockItem } from "../blocks/catalog.ts";
import type { CommandItem } from "../commands/commands.ts";
import type { BubbleToolbar } from "../ui/bubble-toolbar.tsx";
import type { IconName } from "../ui/icons.tsx";
import type { MobileToolbar } from "../ui/mobile-toolbar.tsx";
import type { ToolbarProps } from "../ui/toolbar.tsx";
import type { ToolbarCustomItem, ToolbarItemId, ToolbarMenuId } from "../ui/toolbar-items.ts";

/**
 * A row of your own in the `/` menu (and, through it, in the command palette).
 *
 * @example
 * const signature: HostBlockItem = {
 *   id: "signature",
 *   title: "Signature",
 *   icon: "sparkles",
 *   run: (e) => e.commands.insertText("Ada Lovelace"),
 * };
 * @since 1.0.0
 */
export interface HostBlockItem
  extends Omit<BlockItem, "title" | "label" | "labelParams" | "feature" | "icon" | "keywords"> {
  /** The name shown, in the reader's language. */
  readonly title: string;
  readonly icon?: IconName;
  /** Your own drawing instead of a built-in icon. */
  readonly glyph?: ReactNode;
  /** Extra search terms, any language. */
  readonly keywords?: readonly string[];
  /** Only while this feature is on. */
  readonly feature?: string;
}

/**
 * An action of your own in the block menu.
 *
 * @since 1.0.0
 */
export interface HostBlockAction {
  readonly id: string;
  /** The name shown, in the reader's language. */
  readonly label: string;
  readonly icon?: IconName;
  readonly glyph?: ReactNode;
  readonly hint?: string;
  /** Leave it out for some blocks. */
  when?(block: BlockId, editor: MuharrirEditor): boolean;
  run(block: BlockId, editor: MuharrirEditor): void;
}

/**
 * What the editor's menus offer: add rows, take rows away, change their order. Nothing here is a fork, so new built-in
 * rows still arrive with an update.
 *
 * @example
 * <Editor ui={{ slash: { add: [signature], remove: ["video"], order: ["lists", "text"] } }} />
 * @since 1.0.0
 */
export interface EditorUI {
  readonly slash?: {
    readonly add?: readonly HostBlockItem[];
    /** Ids of built-in rows ({@link BlockItem.id}). */
    readonly remove?: readonly string[];
    /** Groups from the top; those left out follow in their usual order. */
    readonly order?: readonly BlockGroup[];
  };
  readonly blockMenu?: {
    readonly add?: readonly HostBlockAction[];
    /** Ids of built-in rows: `duplicate`, `copyLink`, `moveUp`, `m-turn`, `m-color`, `m-lang`, `lock`, `delete`… */
    readonly remove?: readonly string[];
  };
  readonly bubble?: {
    readonly items?: readonly (Exclude<ToolbarItemId, ToolbarMenuId> | ToolbarCustomItem)[];
  };
  readonly palette?: { readonly add?: readonly CommandItem[] };
}

/**
 * Class names for the editor's parts (Tailwind and friends). They are added next to the documented `muharrir-*` classes.
 *
 * @example
 * <Editor classNames={{ content: "max-w-3xl", toolbar: "border-0" }} />
 * @since 1.0.0
 */
export interface EditorClassNames {
  readonly root?: string;
  readonly editor?: string;
  readonly toolbar?: string;
  readonly content?: string;
  readonly statusBar?: string;
  readonly bubble?: string;
  readonly slash?: string;
  readonly blockMenu?: string;
  readonly handle?: string;
  readonly mobileToolbar?: string;
}

/** What a slot is given: a node, or a function of the editor. */
export type EditorSlot = ReactNode | ((editor: MuharrirEditor) => ReactNode);

/**
 * Places for your own controls inside the editor's frame, in reading order.
 *
 * @example
 * <Editor slots={{ header: <DocumentTitle />, footer: (editor) => <Reactions editor={editor} /> }} />
 * @since 1.0.0
 */
export interface EditorSlots {
  /** Above everything, the toolbar included. */
  readonly header?: EditorSlot;
  /** Between the toolbar and the text. */
  readonly beforeContent?: EditorSlot;
  /** Right under the text. */
  readonly afterContent?: EditorSlot;
  /** Under everything, the status bar included. */
  readonly footer?: EditorSlot;
}

/**
 * Your own components in place of the editor's parts. Each one is rendered where the built-in one would be, only when that
 * part is on, and reads the editor from {@link useEditorContext}.
 *
 * @example
 * <Editor statusBar components={{ StatusBar: () => <MyCounts editor={useEditor()} /> }} />
 * @since 1.0.0
 */
export interface EditorComponents {
  readonly Toolbar?: ComponentType<ToolbarProps>;
  readonly StatusBar?: ComponentType;
  readonly FindBar?: ComponentType;
  readonly BubbleToolbar?: ComponentType<ComponentProps<typeof BubbleToolbar>>;
  readonly MobileToolbar?: ComponentType<ComponentProps<typeof MobileToolbar>>;
  readonly SlashMenu?: ComponentType;
  readonly BlockHandle?: ComponentType;
  readonly BlockMenu?: ComponentType;
  readonly TableControls?: ComponentType;
  readonly MediaControls?: ComponentType;
  readonly CommandPalette?: ComponentType;
  readonly ShortcutsDialog?: ComponentType;
}
