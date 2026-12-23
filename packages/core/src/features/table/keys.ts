import { type CommandProps, Selection } from "../../kernel/index.ts";

const inside = (props: CommandProps, role: string): number => {
  const { $from } = props.state.selection;
  for (let d = $from.depth; d >= 0; d--)
    if ($from.node(d).type.spec["tableRole"] === role) return d;
  return -1;
};

/**
 * Key-driven navigation (`docs/internals/behaviors.md §4.6`, EC-TBL-07). `Tab` in the last cell adds a row; `Shift-Tab` in the first cell
 * leaves the table backwards. List items inside a cell keep their own Tab (indent) — we decline and the chain continues.
 */
export function tableKeyCommands(): Record<string, unknown> {
  const inList = (props: CommandProps): boolean => {
    const { $from } = props.state.selection;
    for (let d = $from.depth; d > 0; d--) {
      const name = $from.node(d).type.name;
      if (name === "listItem" || name === "taskItem") return true;
      if ($from.node(d).type.spec["tableRole"] === "cell") break;
    }
    return false;
  };
  return {
    tableTab: () => (props: CommandProps) => {
      if (inList(props) || inside(props, "table") < 0) return false;
      if (props.commands.goToNextCell()) return true;
      return props.chain().addRowAfter().goToNextCell().run();
    },
    tableShiftTab: () => (props: CommandProps) => {
      if (inList(props)) return false;
      const depth = inside(props, "table");
      if (depth < 0) return false;
      if (props.commands.goToPreviousCell()) return true;
      const { $from } = props.state.selection;
      const before = Selection.findFrom(props.state.doc.resolve($from.before(depth)), -1, true);
      if (!before) return false;
      if (props.dispatch) props.dispatch(props.tr.setSelection(before).scrollIntoView());
      return true;
    },
  };
}
