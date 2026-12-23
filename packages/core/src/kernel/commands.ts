import { closeHistory } from "./pm.ts";
import type { TiptapEditor } from "./tiptap.ts";

type AnyCommand = (...args: readonly unknown[]) => boolean;

// Commands that change content or formatting start a new undo group (EC-UND-01); typing, undo/redo and selection don't.
// One policy for the `commands.*` API and for keyboard shortcuts, so a quick Tab, Shift-Tab, Tab is three undo steps.
const BREAKS_GROUP =
  /^(toggle|unset|wrap|lift|sink|indent|outdent|move|duplicate|insertBlock|insertToggle|insertLink|insertNoteLink|insertDue|updateDue|insertTable|update(?:Image|Video|Audio|File)|add(?:Row|Column)|delete(?:Row|Column|Table)|merge|split|sortTable|distribute|set(?!TextSelection|NodeSelection|Content))/;

/** Start a new undo group before the command `name` if it is one that changes content or formatting. */
export function closeGroupFor(editor: TiptapEditor, name: string): void {
  if (BREAKS_GROUP.test(name) && editor.view) editor.view.dispatch(closeHistory(editor.state.tr));
}

/** Run a registered command by name (typed facades live in the editor module). */
export function runCommand(
  editor: TiptapEditor,
  name: string,
  ...args: readonly unknown[]
): boolean {
  const table = editor.commands as unknown as Readonly<Record<string, AnyCommand | undefined>>; // as-ok: dynamic command table
  const fn = table[name];
  if (!fn) return false;
  closeGroupFor(editor, name);
  return fn(...args);
}
