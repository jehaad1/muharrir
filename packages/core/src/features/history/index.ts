import { CLOSE_AFTER_META } from "../../events/types.ts";
import {
  closeHistory,
  history,
  KernelExtensionBuilder,
  Plugin,
  redo,
  redoDepth,
  runCommand,
  undo,
  undoDepth,
} from "../../kernel/index.ts";
import { defineFeature, type FeatureDefinition } from "../../registry/types.ts";

/** History options. */
export interface HistoryOptions {
  /** How many steps can be undone. */
  readonly depth: number;
  /** Milliseconds within which typing is grouped into one undo step. */
  readonly newGroupDelay: number;
}

/**
 * A transaction marked {@link CLOSE_AFTER_META} closes the undo group after itself too (`closeHistory` alone only
 * closes it before): an empty follow-up transaction tells the history plugin that the next edit starts a new step.
 */
const closeAfterPlugin = (): Plugin =>
  new Plugin({
    appendTransaction: (trs, _before, state) =>
      trs.some((tr) => tr.docChanged && tr.getMeta(CLOSE_AFTER_META) === true)
        ? closeHistory(state.tr).setMeta("addToHistory", false)
        : null,
  });

/** Undo/redo (disabled automatically when collaboration owns undo). */
export const historyFeature: FeatureDefinition<"history", HistoryOptions> =
  /* @__PURE__ */ defineFeature({
    id: "history",
    group: "behavior",
    conflicts: ["collabUndo"],
    keymap: {
      undo: { keys: ["Mod-z"], description: "Undo", command: "undo" },
      redo: { keys: ["Mod-y", "Shift-Mod-z"], description: "Redo", command: "redo" },
    },
    options: { depth: 200, newGroupDelay: 500 },
    extensions: (ctx) => [
      KernelExtensionBuilder.create({
        name: "muharrirHistory",
        addProseMirrorPlugins() {
          return [
            history({ depth: ctx.options.depth, newGroupDelay: ctx.options.newGroupDelay }),
            closeAfterPlugin(),
          ];
        },
        addCommands() {
          return {
            undo:
              () =>
              ({ state, dispatch }) =>
                undo(state, dispatch),
            redo:
              () =>
              ({ state, dispatch }) =>
                redo(state, dispatch),
          };
        },
        addKeyboardShortcuts() {
          return {
            "Mod-z": () => runCommand(this.editor, "undo"),
            "Mod-y": () => runCommand(this.editor, "redo"),
            "Shift-Mod-z": () => runCommand(this.editor, "redo"),
          };
        },
      }),
    ],
  });

/** Number of undo steps available. */
export { redoDepth, undoDepth };
