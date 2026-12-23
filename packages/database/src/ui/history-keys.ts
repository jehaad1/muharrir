import type { DatabaseUI } from "./context.tsx";

/**
 * Ctrl/Cmd+Z, Shift+Ctrl/Cmd+Z and Ctrl/Cmd+Y inside a database undo / redo database edits (the page's own history
 * never sees them: docs/internals/database.md §6). Text inputs keep their native undo.
 */
export function handleHistoryKey(e: React.KeyboardEvent<HTMLElement>, ui: DatabaseUI): void {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
  const key = e.key.toLowerCase();
  if (key !== "z" && key !== "y") return;
  const target = e.target as HTMLElement;
  if (target.closest("input, textarea, select")) return;
  e.preventDefault();
  e.stopPropagation();
  const redo = key === "y" || e.shiftKey;
  void (redo ? ui.history.redo() : ui.history.undo()).then((ok) => {
    if (ok) ui.announce(ui.t(redo ? "database.redone" : "database.undone"));
  });
}
