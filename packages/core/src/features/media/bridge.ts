import type { UploadManager } from "../../uploads/manager.ts";
import { createMediaLoader, type MediaLoader } from "./loader.ts";

/** Per-editor link between the document plugin and the upload manager (created with the editor, bound later). */
export interface UploadBridge {
  /** The manager, or `null` when the editor has no `uploader`. */
  manager: UploadManager | null;
  /** Placeholders deleted by the user (so their uploads are aborted); installed by the editor. */
  onDeleted: ((ids: readonly string[]) => void) | null;
  /** A durable copy of the unfinished uploads is being re-queued (their placeholders show "uploading", not "interrupted"). */
  resuming: boolean;
  /** Load handling shared by this editor's media views: signed URLs and retries (EC-MED-18/19). */
  readonly loader: MediaLoader;
}

/** A fresh, unbound bridge. */
export const createUploadBridge = (): UploadBridge => ({
  manager: null,
  onDeleted: null,
  resuming: false,
  loader: createMediaLoader(),
});
