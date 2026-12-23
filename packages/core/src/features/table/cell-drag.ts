import { Plugin } from "../../kernel/index.ts";
import { CellSelection, tableEditingKey } from "../../kernel/tables.ts";

/**
 * EC-TBL-05: cells chosen with a quick drag stay chosen. While the button is down the tables plugin overrules what the
 * browser selects in the text. Safari reports that selection late, often only after the button is up, and its caret
 * then replaced the cells. So the cells also win after the drag, until the person presses something again.
 */
export function tableCellDragPlugin(): Plugin {
  let held: unknown = null;
  const release = (): boolean => {
    held = null;
    return false;
  };
  return new Plugin({
    appendTransaction(trs, _before, state) {
      const { selection } = state;
      // `-1` is how the tables plugin says that the drag is over.
      if (
        trs.some((tr) => tr.getMeta(tableEditingKey) === -1) &&
        selection instanceof CellSelection
      )
        held = selection;
      return null;
    },
    props: {
      createSelectionBetween: (view) =>
        held === view.state.selection ? view.state.selection : null,
      handleDOMEvents: { mousedown: release, keydown: release, touchstart: release },
    },
  });
}
