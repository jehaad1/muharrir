import { segments } from "../../internal/segment.ts";
import { type EditorState, PluginKey } from "../../kernel/index.ts";

/** An inline suggestion shown after the caret (never part of the document). */
export interface GhostState {
  readonly pos: number;
  readonly text: string;
}

/** Transaction meta: `{ text }` shows a ghost at the caret, `null` clears it. */
export const GHOST_META = "muharrir:ghost";

/** Plugin key; its state is the current {@link GhostState} or `null`. */
export const ghostKey: PluginKey<GhostState | null> = new PluginKey("muharrirGhost");

/** The first word of `text` including the whitespace before it (what `Mod-→` accepts). */
export function nextWord(text: string): string {
  const parts = segments(text, "word");
  if (!parts) return /^\s*\S+/.exec(text)?.[0] ?? text;
  let taken = "";
  for (const seg of parts) {
    taken += seg.segment;
    if (seg.isWordLike) break;
  }
  return taken === "" ? text : taken;
}

/** Where a suggestion may appear: an empty selection at the end of a plain textblock. */
export function canShowGhost(state: EditorState): boolean {
  const { selection } = state;
  if (!selection.empty) return false;
  const { $from } = selection;
  return (
    $from.parent.isTextblock &&
    !$from.parent.type.spec.code &&
    $from.parentOffset === $from.parent.content.size
  );
}
