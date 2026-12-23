import type { EditorOptions, MuharrirEditor } from "@muharrir/core";
import { useEffect } from "react";
import { useCreateEditor } from "./use-create-editor.ts";
import { type UseDraftOptions, useDraft } from "./use-draft.ts";

/** Options of {@link useScratchEditor}. */
export interface UseScratchEditorOptions extends Omit<EditorOptions, "journal"> {
  /** Keep what is typed under this key (restored on the next mount, deleted when the editor is emptied). */
  readonly draft?: UseDraftOptions;
}

/**
 * A one-time editor (`docs/internals/stores.md §6`): modal composers, inline reply boxes, AI preview panels. No journal and no
 * recovery banner, created with the component and destroyed deterministically with it (listeners, uploads and
 * timers go away); with `draft` the content survives a reload. Emptying the editor (`editor.setContent(empty, { emit: true })`
 * after a successful send) deletes the draft.
 *
 * @example
 * const editor = useScratchEditor({ preset: "comment", draft: { key: `reply:${threadId}` } });
 * return <EditorContent editor={editor} />;
 * @since 1.0.0
 */
export function useScratchEditor({
  draft: draftOptions,
  ...options
}: UseScratchEditorOptions = {}): MuharrirEditor {
  const editor = useCreateEditor(options);
  const draft = useDraft({ key: draftOptions?.key ?? "", ...draftOptions });
  const enabled = draftOptions !== undefined;
  const { status, restored } = draft;

  // Restore once the stored draft arrived, and only into an editor nobody has typed in yet.
  useEffect(() => {
    if (!enabled || status !== "ready" || restored === null || editor.dirty || !editor.isEmpty())
      return;
    editor.setContent(restored, { emit: false });
  }, [enabled, status, restored, editor]);

  useEffect(() => {
    if (!enabled) return;
    return editor.on("change", (event) => draft.save(editor.isEmpty() ? null : event.getJSON()));
  }, [enabled, editor, draft]);

  return editor;
}
