import { type DecorationSet, type EditorState, Plugin } from "../../kernel/index.ts";

/**
 * Marks in the editor's DOM (never the stored JSON, `getHTML` or the clipboard) how blocks with no `dir` of their own
 * read, where the stylesheet alone would get it wrong. `data-auto-dir` becomes `direction`:
 *
 * - on the text block the selection's moving end (its head) is in. `unicode-bidi: plaintext` alone lays the line out
 *   right to left but leaves the computed `direction` at the page's, and Blink extends Shift+Arrow and finds the line
 *   edges by `direction` (EC-BID-04), which only matters where the caret is;
 * - on a line with no letter yet, which follows the text before it, else the page (EC-BID-12): `plaintext` sends it
 *   to the left whatever is around it. `data-auto-lines` goes with it and turns `plaintext` off;
 * - on a list or an item that reads the other way from what is around it, so its marker is on its side (EC-BID-13).
 *
 * A `dir` attribute would do the same but defeats every host rule written `:not([dir])`.
 * An edit costs a walk of the blocks it changed. The reading itself (`dir-auto-marks.ts`) is a chunk of its own,
 * fetched when the editor mounts: the first paint does not carry it, and a key pressed before it arrives only misses
 * the marks.
 */
export function dirAutoPlugin(): Plugin {
  let mark: ((state: EditorState) => DecorationSet) | undefined;
  return new Plugin({
    props: { decorations: (state: EditorState) => mark?.(state) },
    view(view) {
      void import("./dir-auto-marks.ts").then((m) => {
        mark = m.directionMarks(view);
        if (!view.isDestroyed) view.setProps({});
      });
      return {};
    },
  });
}
