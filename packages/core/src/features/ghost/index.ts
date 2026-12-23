import {
  Decoration,
  DecorationSet,
  type EditorState,
  KernelExtensionBuilder,
  Plugin,
  type Transaction,
} from "../../kernel/index.ts";
import { defineFeature, type FeatureDefinition } from "../../registry/types.ts";

export { canShowGhost, GHOST_META, type GhostState, ghostKey, nextWord } from "./state.ts";

import { canShowGhost, GHOST_META, type GhostState, ghostKey, nextWord } from "./state.ts";

const typed = (tr: Transaction): string | null => {
  if (tr.steps.length !== 1) return null;
  const step = tr.steps[0]?.toJSON() as
    | { stepType?: string; from?: number; to?: number; slice?: { content?: { text?: string }[] } }
    | undefined;
  if (step?.stepType !== "replace" || step.from !== step.to) return null;
  const nodes = step.slice?.content ?? [];
  return nodes.length === 1 && typeof nodes[0]?.text === "string" ? nodes[0].text : null;
};

function accept(
  state: EditorState,
  dispatch: ((tr: Transaction) => void) | undefined,
  all: boolean,
): boolean {
  const ghost = ghostKey.getState(state);
  if (!ghost) return false;
  if (dispatch) {
    const text = all ? ghost.text : nextWord(ghost.text);
    const tr = state.tr.insertText(text, ghost.pos).setMeta("muharrir:source", "agent");
    dispatch(tr);
  }
  return true;
}

/**
 * Inline suggestions ("ghost text"): a widget decoration after the caret. `Tab` accepts all, `Mod-→` the next word,
 * `Esc` dismisses; typing the characters the ghost starts with consumes it (no new request); anything else (another
 * selection, an unrelated edit) clears it. Accepting is one transaction attributed to the agent.
 */
export const ghost: FeatureDefinition<"ghost"> = /* @__PURE__ */ defineFeature({
  id: "ghost",
  group: "ai",
  keymap: {
    ghostAccept: {
      keys: ["Tab"],
      description: "Accept the suggestion",
      command: "ghostAccept",
      stage: 3,
    },
    ghostAcceptWord: {
      keys: ["Mod-ArrowRight"],
      description: "Accept the next word of the suggestion",
      command: "ghostAcceptWord",
      stage: 3,
    },
    ghostDismiss: {
      keys: ["Escape"],
      description: "Dismiss the suggestion",
      command: "ghostDismiss",
      stage: 3,
    },
  },
  extensions: () => [
    KernelExtensionBuilder.create({
      name: "muharrirGhost",
      priority: 950, // above muharrirBehaviors (900): Tab/Esc belong to the ghost while one is visible
      addCommands() {
        return {
          ghostAccept:
            () =>
            ({ state, dispatch }) =>
              accept(state, dispatch, true),
          ghostAcceptWord:
            () =>
            ({ state, dispatch }) =>
              accept(state, dispatch, false),
          ghostDismiss:
            () =>
            ({ state, dispatch }) => {
              if (!ghostKey.getState(state)) return false;
              dispatch?.(state.tr.setMeta(GHOST_META, null));
              return true;
            },
        };
      },
      addKeyboardShortcuts() {
        const run = (name: "ghostAccept" | "ghostAcceptWord" | "ghostDismiss") => (): boolean =>
          ghostKey.getState(this.editor.state)
            ? (this.editor.commands as unknown as Record<string, () => boolean>)[name]?.() === true
            : false; // as-ok: dynamic command table
        return {
          Tab: run("ghostAccept"),
          "Mod-ArrowRight": run("ghostAcceptWord"),
          Escape: run("ghostDismiss"),
        };
      },
      addProseMirrorPlugins() {
        return [
          new Plugin<GhostState | null>({
            key: ghostKey,
            state: {
              init: () => null,
              apply(tr, value, _old, state) {
                const meta = tr.getMeta(GHOST_META) as { text: string } | null | undefined;
                if (meta !== undefined) {
                  return meta && meta.text !== "" && canShowGhost(state)
                    ? { pos: state.selection.from, text: meta.text }
                    : null;
                }
                if (!value) return null;
                if (tr.docChanged) {
                  const inserted = typed(tr);
                  if (
                    inserted &&
                    value.text.startsWith(inserted) &&
                    state.selection.from === value.pos + inserted.length
                  ) {
                    const rest = value.text.slice(inserted.length);
                    return rest === "" ? null : { pos: value.pos + inserted.length, text: rest };
                  }
                  return null;
                }
                return tr.selectionSet && state.selection.from !== value.pos ? null : value;
              },
            },
            props: {
              decorations(state) {
                const value = ghostKey.getState(state);
                if (!value || value.pos > state.doc.content.size) return null;
                return DecorationSet.create(state.doc, [
                  Decoration.widget(
                    value.pos,
                    (view) => {
                      const el = view.dom.ownerDocument.createElement("span");
                      el.className = "muharrir-ghost";
                      el.setAttribute("aria-hidden", "true");
                      el.setAttribute("dir", "auto");
                      el.textContent = value.text; // never markup
                      return el;
                    },
                    {
                      side: 1,
                      key: `ghost-${value.pos}-${value.text}`,
                      ignoreSelection: true,
                      stopEvent: () => true,
                    },
                  ),
                ]);
              },
            },
          }),
        ];
      },
    }),
  ],
});
