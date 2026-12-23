import { Plugin, PluginKey } from "../../kernel/index.ts";

/** What the plugin needs from the editor: its undo and redo, read when the event arrives (bound to the live state). */
export interface HistoryCommands {
  undo(): boolean;
  redo(): boolean;
}

/**
 * Native undo/redo (`beforeinput` `historyUndo` / `historyRedo`: the iOS toolbar and shake gesture, Android keyboards,
 * the macOS Edit menu) act on the editor's own history instead of the browser's, which knows nothing of ProseMirror's
 * document. Ignored (but still canceled) while an IME composition is open, like `Mod-z` (`docs/internals/edge-cases.md` EC-INP-23/24).
 */
export function historyInputPlugin(commands: () => HistoryCommands): Plugin {
  return new Plugin({
    key: new PluginKey("muharrirHistoryInput"),
    props: {
      handleDOMEvents: {
        beforeinput(view, event) {
          const type = (event as InputEvent).inputType;
          if (type !== "historyUndo" && type !== "historyRedo") return false;
          event.preventDefault();
          if (!view.composing) {
            const history = commands();
            if (type === "historyUndo") history.undo();
            else history.redo();
          }
          return true;
        },
      },
    },
  });
}
