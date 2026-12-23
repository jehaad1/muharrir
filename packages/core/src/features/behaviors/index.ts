import {
  BlockRangeSelection,
  gapCursor,
  KernelExtensionBuilder,
  NodeSelection,
  type ProseCommand,
  runCommand,
  type TiptapEditor,
} from "../../kernel/index.ts";
import { defineFeature, type FeatureDefinition } from "../../registry/types.ts";
import { backspaceCommand, deleteCommand } from "./backspace.ts";
import { type ClearFormattingOptions, clearFormatting } from "./clear-formatting.ts";
import { enterCommand, modEnter } from "./enter.ts";
import { expandSelectionPlugin } from "./expand-state.ts";
import { BEHAVIOR_DEFAULTS, type BehaviorOptions } from "./helpers.ts";
import { historyInputPlugin } from "./history-input.ts";
import { muharrirInputRules } from "./input-rules.ts";
import { insertBlock } from "./insert-block.ts";
import {
  blockSelectionPlugin,
  duplicateBlocks,
  enterBlockSelection,
  moveBlock,
  moveBlockSelection,
  selectAllStaged,
  selectBlockUp,
} from "./select.ts";
import { blockTab, codeTab, indentBlock, listTab } from "./tab.ts";
import { triggerPlugin } from "./triggers.ts";

export type { BehaviorOptions } from "./helpers.ts";

/** Run a ProseMirror command against the live editor view. */
const run =
  (editor: TiptapEditor, command: ProseCommand): (() => boolean) =>
  () =>
    editor.view
      ? command(editor.state, editor.view.dispatch.bind(editor.view), editor.view)
      : false;

/**
 * Expand/contract selection is rare and needs the segmenter ladder: its code is a separate chunk, loaded on first use
 * (the key is consumed at once; the selection changes as soon as the chunk is there).
 */
const lazyExpand =
  (which: "expandSelection" | "contractSelection"): ProseCommand =>
  (_state, dispatch, view) => {
    if (dispatch && view)
      void import("./expand.ts").then((m) => {
        if (!view.isDestroyed) m[which](view.state, view.dispatch.bind(view), view);
      });
    return true;
  };

/** Run a registered list command through the engine (list nodes come from the engine's list extension). */
const listRunner =
  (editor: TiptapEditor) =>
  (command: "sinkListItem" | "liftListItem", itemType: string): boolean =>
    runCommand(editor, command, itemType);

/** Backspace right after an input rule reverts it to the typed text (EC-INP-01). */
const undoRule =
  (editor: TiptapEditor): ProseCommand =>
  () =>
    runCommand(editor, "undoInputRule");

/** Inserting content over a block selection would replace the blocks: such keys are consumed instead. */
const swallowOnBlockSelection: ProseCommand = (state) =>
  state.selection instanceof BlockRangeSelection || state.selection instanceof NodeSelection;

/** First command that handles the key wins. */
const first =
  (...commands: readonly ProseCommand[]): ProseCommand =>
  (state, dispatch, view) =>
    commands.some((c) => c(state, dispatch, view));

/** `/` plus `@` (mentions, dates), `:` (emoji) and `[` (the `[[` note picker) when those features are on. */
function triggersFor(base: readonly string[], enabled: ReadonlySet<string>): readonly string[] {
  const extra = [
    ...(enabled.has("mention") || enabled.has("date") ? ["@"] : []),
    ...(enabled.has("emoji") ? [":"] : []),
    ...(enabled.has("noteLink") ? ["["] : []),
  ];
  return [...new Set([...base, ...extra])];
}

/**
 * Context-aware Enter / Backspace / Delete / Tab / Esc / select-all and block selection (`docs/internals/behaviors.md`).
 * It runs before the engine's default keymap, so every rule here is a deliberate deviation from native behavior.
 */
export const behaviors: FeatureDefinition<"behaviors", BehaviorOptions> =
  /* @__PURE__ */ defineFeature({
    id: "behaviors",
    group: "behavior",
    requires: ["paragraph"],
    options: BEHAVIOR_DEFAULTS,
    keymap: {
      enter: {
        keys: ["Enter"],
        description: "Context-aware Enter (split, exit container, toggle, code)",
        command: "enter",
        stage: 4,
        contexts: ["paragraph", "heading", "callout", "blockquote"],
      },
      enterModal: {
        keys: ["Enter"],
        description: "Enter in code blocks, toggles and list items with children",
        command: "enter",
        stage: 3,
        contexts: ["codeBlock", "toggleSummary", "toggleContent", "listItem", "taskItem"],
      },
      exitBelow: {
        keys: ["Mod-Enter"],
        description: "New paragraph below the container / toggle open-close / check task",
        command: "exitBelow",
        stage: 4,
      },
      backspace: {
        keys: ["Backspace"],
        description: "Convert before merge; select atoms; delete block selection",
        command: "backspace",
        stage: 4,
      },
      deleteForward: {
        keys: ["Delete"],
        description: "Select next atom; delete block selection",
        command: "deleteForward",
        stage: 4,
      },
      listTab: {
        keys: ["Tab", "Shift-Tab"],
        description: "Sink / lift a list item; impossible moves are consumed",
        command: "listTab",
        stage: 3,
        contexts: ["listItem", "taskItem"],
      },
      indent: {
        keys: ["Tab"],
        description: "Indent block / insert indent in code",
        command: "indentBlock",
        stage: 4,
        contexts: ["paragraph", "heading", "codeBlock"],
      },
      outdent: {
        keys: ["Shift-Tab"],
        description: "Outdent block / lines in code",
        command: "outdentBlock",
        stage: 4,
        contexts: ["paragraph", "heading", "codeBlock"],
      },
      selectBlock: {
        keys: ["Escape"],
        description: "Select block → parent container → clear",
        command: "selectBlock",
        stage: 5,
      },
      selectAll: {
        keys: ["Mod-a"],
        description: "Select block text → container → document",
        command: "selectAll",
        stage: 6,
      },
      expandSelection: {
        keys: ["Mod-Alt-Shift-ArrowRight"],
        description: "Expand selection: grapheme → word → sentence → block → container → document",
        command: "expandSelection",
        stage: 6,
      },
      clearFormatting: {
        keys: ["Mod-\\"],
        description: "Clear text formatting (marks) of the selection",
        command: "clearFormatting",
      },
      contractSelection: {
        keys: ["Mod-Alt-Shift-ArrowLeft"],
        description: "Contract the selection back, one level",
        command: "contractSelection",
        stage: 6,
      },
      blockUp: {
        keys: ["ArrowUp", "Shift-ArrowUp"],
        description: "Move/extend block selection up",
        command: "blockUp",
        stage: 5,
      },
      blockDown: {
        keys: ["ArrowDown", "Shift-ArrowDown"],
        description: "Move/extend block selection down",
        command: "blockDown",
        stage: 5,
      },
      moveBlockUp: {
        keys: ["Mod-Shift-ArrowUp"],
        description: "Move block up",
        command: "moveBlockUp",
        stage: 6,
      },
      moveBlockDown: {
        keys: ["Mod-Shift-ArrowDown"],
        description: "Move block down",
        command: "moveBlockDown",
        stage: 6,
      },
      duplicateBlock: {
        keys: ["Mod-d"],
        description: "Duplicate block",
        command: "duplicateBlock",
        stage: 6,
      },
    },
    extensions: (ctx) => {
      const opts = ctx.options;
      return [
        KernelExtensionBuilder.create({
          name: "muharrirBehaviors",
          priority: 900,
          addProseMirrorPlugins() {
            const e = this.editor;
            return [
              gapCursor(),
              blockSelectionPlugin(),
              expandSelectionPlugin(),
              triggerPlugin(triggersFor(opts.triggers, ctx.enabled)),
              historyInputPlugin(() => ({
                undo: () => e.commands["undo"]?.() ?? false,
                redo: () => e.commands["redo"]?.() ?? false,
              })),
            ];
          },
          addInputRules() {
            return muharrirInputRules(this.editor, ctx.enabled, {
              typography: opts.typography,
              locale: ctx.lang,
            });
          },
          addCommands() {
            return {
              insertText:
                (text: string) =>
                ({ state, dispatch }) => {
                  if (dispatch) dispatch(state.tr.insertText(text));
                  return true;
                },
              insertBlock:
                (type: string, attrs?: Readonly<Record<string, unknown>>) =>
                ({ state, dispatch }) =>
                  insertBlock(type, attrs)(state, dispatch),
              clearFormatting:
                (options?: ClearFormattingOptions) =>
                ({ state, dispatch }) =>
                  clearFormatting(options)(state, dispatch),
              selectBlock:
                () =>
                ({ state, dispatch }) =>
                  selectBlockUp(state, dispatch),
              moveBlockUp:
                () =>
                ({ state, dispatch }) =>
                  moveBlock(-1)(state, dispatch),
              moveBlockDown:
                () =>
                ({ state, dispatch }) =>
                  moveBlock(1)(state, dispatch),
              duplicateBlock:
                () =>
                ({ state, dispatch }) =>
                  duplicateBlocks(state, dispatch),
              indentBlock:
                () =>
                ({ state, dispatch }) =>
                  indentBlock(1)(state, dispatch),
              outdentBlock:
                () =>
                ({ state, dispatch }) =>
                  indentBlock(-1)(state, dispatch),
            };
          },
          addKeyboardShortcuts() {
            const e = this.editor;
            return {
              Enter: run(e, first(enterBlockSelection, enterCommand(opts))),
              "Shift-Enter": run(e, swallowOnBlockSelection),
              "Mod-Enter": run(e, modEnter()),
              Backspace: run(e, first(undoRule(e), backspaceCommand)),
              "Mod-Shift-Backspace": run(e, backspaceCommand),
              Delete: run(e, deleteCommand),
              Tab: run(
                e,
                first(codeTab(opts, false), listTab(listRunner(e), false), blockTab(opts, false)),
              ),
              "Shift-Tab": run(
                e,
                first(codeTab(opts, true), listTab(listRunner(e), true), blockTab(opts, true)),
              ),
              Escape: run(e, selectBlockUp),
              "Mod-a": run(e, selectAllStaged),
              "Mod-Alt-Shift-ArrowRight": run(e, lazyExpand("expandSelection")),
              "Mod-Alt-Shift-ArrowLeft": run(e, lazyExpand("contractSelection")),
              ArrowUp: run(e, moveBlockSelection(-1, false)),
              ArrowDown: run(e, moveBlockSelection(1, false)),
              "Shift-ArrowUp": run(e, moveBlockSelection(-1, true)),
              "Shift-ArrowDown": run(e, moveBlockSelection(1, true)),
              "Mod-Shift-ArrowUp": run(e, moveBlock(-1)),
              "Mod-Shift-ArrowDown": run(e, moveBlock(1)),
              "Mod-d": run(e, duplicateBlocks),
              "Mod-\\": run(e, clearFormatting()),
            };
          },
        }),
      ];
    },
  });
