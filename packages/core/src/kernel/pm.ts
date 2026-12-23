/**
 * ProseMirror re-exports. The kernel is the ONLY place allowed to import engine packages (ADR-25);
 * the rest of the codebase imports these names from `../kernel/index.ts`.
 */

export {
  chainCommands,
  deleteSelection,
  joinBackward,
  joinForward,
  liftEmptyBlock,
  selectNodeBackward,
  selectNodeForward,
  splitBlock,
} from "@tiptap/pm/commands";
export { GapCursor, gapCursor } from "@tiptap/pm/gapcursor";
export { closeHistory, history, redo, redoDepth, undo, undoDepth } from "@tiptap/pm/history";
export type {
  AttributeSpec,
  DOMOutputSpec,
  MarkSpec,
  NodeSpec,
  ParseRule,
} from "@tiptap/pm/model";
export {
  ContentMatch,
  DOMParser as ProseDOMParser,
  DOMSerializer,
  Fragment,
  Mark as ProseMark,
  MarkType,
  Node as ProseNode,
  NodeRange,
  NodeType,
  ResolvedPos,
  Schema,
  Slice,
} from "@tiptap/pm/model";
export type { Command as ProseCommand } from "@tiptap/pm/state";
export {
  AllSelection,
  EditorState,
  NodeSelection,
  Plugin,
  PluginKey,
  Selection,
  TextSelection,
  Transaction,
} from "@tiptap/pm/state";

export type { Mappable } from "@tiptap/pm/transform";
export {
  AddMarkStep,
  AttrStep,
  canJoin,
  canSplit,
  findWrapping,
  liftTarget,
  Mapping,
  RemoveMarkStep,
  ReplaceAroundStep,
  ReplaceStep,
  Step,
  StepMap,
  Transform,
} from "@tiptap/pm/transform";
export type { EditorView } from "@tiptap/pm/view";
export { Decoration, DecorationSet } from "@tiptap/pm/view";
