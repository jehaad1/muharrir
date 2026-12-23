import {
  type MuharrirEditor,
  resolveStablePoint,
  type StableRange,
  toStablePoint,
} from "@muharrir/core";

/** A piece of the document that is followed while people write around it. */
export interface TrackedRange {
  /** Where `text` stands now, or `null` when it was changed (or cannot be told apart any more). */
  find(text: string): { readonly from: number; readonly to: number } | null;
  /** The text that stands there now (`null` when nothing is left of it). */
  read(): string | null;
  release(): void;
}

/**
 * Follow `from..to` through edits. Two ways, because one is not enough: positions mapped through every transaction
 * (typing before the range, in its own paragraph too), and block id + offset for a sync that replaces the document as
 * a whole when a peer writes (Yjs), where mapped positions collapse. Whoever finds the expected text there is right.
 */
export function trackRange(editor: MuharrirEditor, from: number, to: number): TrackedRange {
  const { doc } = editor.tiptap.state;
  let mapped = { from, to };
  const start = toStablePoint(doc, from);
  const end = toStablePoint(doc, to);
  const stable: StableRange | null = start && end ? { start, end } : null;
  const follow = ({
    transaction: { docChanged, mapping },
  }: {
    readonly transaction: {
      readonly docChanged: boolean;
      readonly mapping: { map(pos: number, side: number): number };
    };
  }): void => {
    // Written right at either edge is outside: not what the model was asked about.
    if (docChanged) mapped = { from: mapping.map(mapped.from, 1), to: mapping.map(mapped.to, -1) };
  };
  editor.tiptap.on("transaction", follow);
  const places = (): { from: number; to: number }[] => {
    const now = editor.tiptap.state.doc;
    const a = stable && resolveStablePoint(now, stable.start);
    const b = stable && resolveStablePoint(now, stable.end);
    return [
      mapped,
      ...(typeof a === "number" && typeof b === "number" ? [{ from: a, to: b }] : []),
    ].filter((r) => r.from < r.to && r.to <= now.content.size);
  };
  const textOf = (r: { from: number; to: number }): string =>
    editor.selection.textBetween(r.from, r.to);
  return {
    find: (text) => places().find((r) => textOf(r) === text) ?? null,
    read: () =>
      places()
        .map(textOf)
        .find((t) => t !== "") ?? null,
    release: () => void editor.tiptap.off("transaction", follow),
  };
}
