import type { MuharrirEditor } from "@muharrir/core";
import { useEffect, useState } from "react";

/** One note the `[[` picker can link to. */
export interface NoteLinkRef {
  readonly id: string;
  readonly title: string;
  /** A quiet second line (the folder, "edited 2 days ago"); shown in its own direction. */
  readonly hint?: string;
}

/** Host adapter behind the `[[` picker: async, abortable, JSON-safe (like the mention directories). */
export interface NoteLinkDirectory {
  search(query: string, ctx: { readonly signal: AbortSignal }): Promise<readonly NoteLinkRef[]>;
  /** Make a note with this title and return it (the picker's last row); omit to offer existing notes only. */
  create?(title: string): Promise<NoteLinkRef | null>;
}

/** One row of the `[[` picker. */
export interface NoteItem {
  readonly id: string;
  readonly drawn: "note" | "new";
  readonly label: string;
  readonly hint?: string;
  readonly run: () => void;
}

const same = (a: string, b: string): boolean =>
  a.localeCompare(b, undefined, { sensitivity: "base" }) === 0;

/** What the directory answered, and for which query. */
export interface NoteResults {
  readonly notes: readonly NoteLinkRef[];
  /** The answer is for the query typed now (until then "New note" is not offered: Enter must not make a note). */
  readonly settled: boolean;
}

/** Notes for the `[[` query, debounced and abortable; stale answers never overwrite newer ones. */
export function useNoteResults(
  directory: NoteLinkDirectory | undefined,
  query: string,
  active: boolean,
): NoteResults {
  const [found, setFound] = useState<{
    readonly query: string;
    readonly notes: readonly NoteLinkRef[];
  }>({
    query: "",
    notes: [],
  });
  useEffect(() => {
    if (!active || !directory) {
      setFound({ query: "", notes: [] });
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void directory
        .search(query, { signal: controller.signal })
        .catch(() => [])
        .then((notes) => {
          if (!controller.signal.aborted) setFound({ query, notes: notes.slice(0, 8) });
        });
    }, 60);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [directory, query, active]);
  return { notes: found.notes, settled: active && found.query === query };
}

/**
 * The rows of the `[[` picker: the matching notes, then "New note “…”" when the host can create one and no note has
 * exactly that title. `consume` removes the typed `[[query` before a row runs.
 */
export function noteItems(
  editor: MuharrirEditor,
  directory: NoteLinkDirectory | undefined,
  query: string,
  results: NoteResults,
  consume: (fn: () => void) => void,
): NoteItem[] {
  const found = results.notes;
  const link = (n: NoteLinkRef): void => {
    editor.commands.insertNoteLink({ noteId: n.id, title: n.title });
  };
  const out: NoteItem[] = found.map((n) => ({
    id: `note-${n.id}`,
    drawn: "note",
    label: n.title || editor.t.t("noteLink.untitled"),
    ...(n.hint ? { hint: n.hint } : {}),
    run: () => consume(() => link(n)),
  }));
  const title = query.trim();
  const create = directory?.create;
  if (title && create && results.settled && !found.some((n) => same(n.title, title)))
    out.push({
      id: "note-new",
      drawn: "new",
      label: editor.t.t("noteLink.create", { title }),
      run: () =>
        consume(() => {
          void create(title).then((n) => {
            if (n && !editor.isDestroyed) link(n);
          });
        }),
    });
  return out;
}
