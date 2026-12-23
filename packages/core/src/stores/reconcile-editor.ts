import type { JSONObject } from "../internal/json.ts";
import { type MergeOptions, type MergeResult, mergeDocuments } from "./merge.ts";

/** The part of an editor {@link reconcileRemote} needs. */
export interface ReconcilableEditor {
  getJSON(): JSONObject;
  setContent(
    content: JSONObject,
    options?: { keepHistory?: boolean; emit?: boolean },
  ): { readonly ok: boolean };
}

/** Options of {@link reconcileRemote}. */
export interface ReconcileRemoteOptions extends MergeOptions {
  /**
   * When to put the merged document into the editor: `clean` (default) only when nothing clashed — otherwise the host
   * shows `conflicts` and decides — or `always` (the policy of `onConflict` already decided what is kept).
   */
  readonly apply?: "clean" | "always";
}

/** What {@link reconcileRemote} did. */
export interface ReconcileRemoteResult extends MergeResult {
  /** The merged document is now in the editor. */
  readonly applied: boolean;
}

/**
 * A remote update arrived (`DocumentStore.subscribe`, a save conflict) while the local editor has unsaved edits
 * (EC-STO-23): merge block by block instead of overwriting. `base` is the document both sides started from (the
 * last version this tab loaded or saved), the editor holds `mine`, `remote` is what arrived. A clean merge is applied
 * as one undo step that keeps the history; clashes are returned in `conflicts` and nothing is overwritten.
 *
 * @example
 * store.subscribe?.(id, (remote) => {
 *   const r = reconcileRemote(editor, lastSaved.json, remote.json);
 *   if (r.conflicts.length > 0) showMergeDialog(r);
 *   lastSaved = remote;
 * });
 * @since 1.0.0
 */
export function reconcileRemote(
  editor: ReconcilableEditor,
  base: JSONObject,
  remote: JSONObject,
  options: ReconcileRemoteOptions = {},
): ReconcileRemoteResult {
  const merged = mergeDocuments(base, editor.getJSON(), remote, options);
  const apply = (options.apply ?? "clean") === "always" || merged.conflicts.length === 0;
  const applied = apply && editor.setContent(merged.json, { keepHistory: true }).ok;
  return { ...merged, applied };
}
