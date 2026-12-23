/** TipTap re-exports for feature authors (kernel seam, ADR-25). */

export type {
  AnyExtension,
  CommandProps,
  Extensions,
  JSONContent,
  KeyboardShortcutCommand,
  MarkdownParseHelpers,
  MarkdownRendererHelpers,
  MarkdownToken,
  RawCommands,
} from "@tiptap/core";
export {
  combineTransactionSteps,
  createAtomBlockMarkdownSpec,
  createBlockMarkdownSpec,
  Editor as TiptapEditor,
  Extension as KernelExtensionBuilder,
  findChildren,
  findChildrenInRange,
  findParentNode,
  getChangedRanges,
  getSchema,
  InputRule,
  isNodeSelection,
  Mark as KernelMarkBuilder,
  markInputRule,
  mergeAttributes,
  Node as KernelNodeBuilder,
  nodeInputRule,
  resolveFocusPosition,
  textblockTypeInputRule,
  wrappingInputRule,
} from "@tiptap/core";
export {
  BulletList,
  ListItem,
  ListKeymap,
  OrderedList,
  TaskItem,
  TaskList,
} from "@tiptap/extension-list";
