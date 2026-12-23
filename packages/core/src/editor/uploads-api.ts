import type { Emitter } from "../events/emitter.ts";
import type { EventMap } from "../events/types.ts";
import { setAttrs } from "../features/media/attrs.ts";
import type { UploadBridge } from "../features/media/bridge.ts";
import { findUploadNode, UPLOADS_REFRESH } from "../features/media/uploads-plugin.ts";
import type { Translator } from "../i18n/translator.ts";
import type { MessageKey } from "../i18n/types.ts";
import type { Kernel } from "../kernel/index.ts";
import { dropPoint } from "../paste/drop-point.ts";
import type { PolicyGuard } from "../policy/policy.ts";
import type { BlobStore } from "../uploads/blob-store.ts";
import { createUploadManager, type UploadManager } from "../uploads/manager.ts";
import type {
  FileLike,
  RejectReason,
  Transport,
  Uploader,
  UploadId,
  UploadKind,
  UploadRecord,
} from "../uploads/types.ts";

/** Host hook that measures a file before upload (pixel size / duration): browsers use `createImageBitmap`. */
export type MeasureFile = (
  file: File,
  kind: UploadKind,
) => Promise<{ width?: number; height?: number; durationMs?: number } | null>;

/** Options of `editor.uploads` (host adapter plus test/native hooks). */
export interface UploadSettings {
  /** Replace the default XHR/fetch transport (tests, native hosts). */
  readonly transport?: Transport;
  readonly measure?: MeasureFile;
  /**
   * Keep the bytes of unfinished uploads in a durable {@link BlobStore} so a reload or crash does not lose them
   * (EC-STO-12): `resume()` (called for you at start-up) re-queues them under their placeholders. Files above
   * `maxBytes` (default 25 MB) are not kept; their placeholder shows "interrupted" with a "choose the file again"
   * action. Use one store per document (or user): blobs whose placeholder is gone are removed after `maxAgeMs`
   * (default 7 days).
   */
  readonly persist?: {
    readonly store: BlobStore;
    readonly maxBytes?: number;
    readonly maxAgeMs?: number;
  };
}

/** Outcome of {@link UploadsApi.resume}. */
export interface ResumeResult {
  /** Placeholders whose file was re-queued. */
  readonly resumed: number;
  /** Placeholders with no persisted file (too large, storage refused, cleared): they need the file again. */
  readonly missing: number;
  /** Persisted files of vanished placeholders removed because they are older than `maxAgeMs`. */
  readonly discarded: number;
}

/** Outcome of {@link UploadsApi.insertFiles}. */
export interface InsertFilesResult {
  readonly inserted: readonly {
    readonly id: UploadId;
    readonly name: string;
    readonly kind: UploadKind;
  }[];
  readonly rejected: readonly { readonly name: string; readonly reason: RejectReason }[];
}

/** State of the placeholder bound to an upload id. */
export type UploadState = "uploading" | "failed" | "interrupted" | "done";

/** `editor.uploads`. */
export interface UploadsApi {
  /** An `uploader` adapter was supplied. */
  readonly enabled: boolean;
  /**
   * Validate files (content sniffing, limits), insert one placeholder per accepted file — in order, at `pos` or the
   * caret, as ONE undo step — and start uploading (EC-MED-01). Rejected files never get a placeholder.
   */
  insertFiles(
    files: readonly File[],
    options?: {
      readonly pos?: number;
      /** In front of the block at `pos` instead of after it, where it may stand there. */
      readonly before?: boolean;
    },
  ): Promise<InsertFilesResult>;
  /** Retry a failed upload (the bytes are still in memory). */
  retry(uploadId: string): boolean;
  /** Abort the upload and remove its placeholder. */
  cancel(uploadId: string): boolean;
  get(uploadId: string): UploadRecord | undefined;
  list(): readonly UploadRecord[];
  /** Uploads still queued or running — the unsaved-work guard (EC-MED-16). */
  pending(): number;
  stateOf(uploadId: string): UploadState;
  /**
   * Re-queue the persisted files of placeholders that are in the document (`uploads.persist`). Runs once at start-up;
   * call it again after loading another document.
   */
  resume(): Promise<ResumeResult>;
  /** Give an interrupted placeholder the file the person picked again; resolves `true` when it was accepted. */
  attachFile(uploadId: string, file: File): Promise<boolean>;
  subscribe(listener: () => void): () => void;
}

/** What {@link createUploadsApi} needs from the editor. */
export interface UploadsDeps {
  readonly uploader: Uploader | undefined;
  readonly settings: UploadSettings | undefined;
  readonly kernel: () => Kernel | null;
  readonly bridge: UploadBridge;
  readonly features: ReadonlySet<string>;
  readonly emitter: Emitter<EventMap>;
  readonly policy: PolicyGuard;
  readonly t: Translator;
  readonly canEdit: () => boolean;
  readonly newId: () => string;
}

const KINDS: readonly UploadKind[] = ["image", "video", "audio", "file"];

/** Build `editor.uploads`; the manager exists only when an `uploader` was given. */
export function createUploadsApi(deps: UploadsDeps): {
  api: UploadsApi;
  /** Where dropped files go. */
  place: typeof dropPoint;
  dispose(): void;
} {
  const { uploader, bridge, emitter, t } = deps;
  const manager: UploadManager | null = uploader
    ? createUploadManager({
        uploader,
        newId: deps.newId,
        ...(deps.settings?.persist
          ? {
              persist: {
                store: deps.settings.persist.store,
                maxBytes: deps.settings.persist.maxBytes ?? 25 * 1024 * 1024,
              },
            }
          : {}),
        ...(deps.settings?.transport ? { transport: deps.settings.transport } : {}),
      })
    : null;
  bridge.manager = manager;
  // EC-MED-18/19: media views sign private URLs through the host's resolver and retry failed loads.
  bridge.loader.resolveUrl = uploader?.resolveUrl ? uploader.resolveUrl.bind(uploader) : null;
  if (uploader?.loadRetryDelays) bridge.loader.retryDelays = uploader.loadRetryDelays;
  bridge.loader.onFailed = () =>
    emitter.emit("notice", {
      code: "media.load-failed",
      // People read this (hosts show notices); the address stays out: a signed URL carries its credentials.
      message: t.t("media.loadFailed"),
      level: "warning",
    });
  const listeners = new Set<() => void>();
  /** Say that something about uploads went wrong; the notice's code is the message's key unless another is given. */
  const say = (key: MessageKey, name = "", code: string = key): void =>
    emitter.emit("notice", { code, message: t.t(key, { name }), level: "warning" });
  const refused = (reason: RejectReason, key: MessageKey, name: string): void =>
    say(key, name, `upload.${reason}`);
  const allowed = new Set(KINDS.filter((k) => deps.features.has(k)));

  const refresh = (): void => {
    const kernel = deps.kernel();
    if (kernel && !kernel.isDestroyed)
      kernel.dispatch(
        kernel.state.tr.setMeta(UPLOADS_REFRESH, true).setMeta("addToHistory", false),
      );
    for (const l of [...listeners]) l();
  };

  /** Swap a finished placeholder for its final URL without touching undo history (EC-MED-12/17). */
  const complete = (record: UploadRecord): void => {
    const kernel = deps.kernel();
    if (!kernel || kernel.isDestroyed || !record.url) return;
    const at = findUploadNode(kernel.state.doc, record.id);
    if (!at) return;
    const tr = kernel.state.tr;
    setAttrs(tr, at.pos, at.node.attrs, { ...at.node.attrs, src: record.url, uploadId: null });
    kernel.dispatch(tr.setMeta("addToHistory", false).setMeta(UPLOADS_REFRESH, true));
  };

  const off = manager?.subscribe((event) => {
    emitter.emit("upload", event);
    if (event.type === "progress") return;
    if (event.type === "done") complete(event.record);
    else {
      if (event.type === "error") say("upload.failed", event.record.meta.name);
      refresh();
    }
  });
  bridge.onDeleted = (ids) => {
    for (const id of ids) manager?.forget(id);
  };

  const api: UploadsApi = {
    enabled: manager !== null,
    async insertFiles(files, options = {}) {
      const result: InsertFilesResult = { inserted: [], rejected: [] };
      if (!manager) {
        say("upload.noUploader");
        return result;
      }
      if (!deps.canEdit()) return result; // EC-MED-29: read-only editors take no files, silently
      const decision = deps.policy.check({ action: "upload", detail: `${files.length} files` });
      if (decision !== true) {
        say("upload.denied");
        return result;
      }
      const code = await import("../uploads/intake.ts").catch(() => null);
      if (!code) {
        for (const { name } of files) say("upload.failed", name);
        return result;
      }
      return code.insertUploads(manager, files, {
        ...options,
        allowed,
        measure: deps.settings?.measure,
        kernel: deps.kernel,
        refused,
      });
    },
    retry: (id) => manager?.retry(id) ?? false,
    cancel(id) {
      const kernel = deps.kernel();
      const at = kernel ? findUploadNode(kernel.state.doc, id) : null;
      if (kernel && at && deps.canEdit())
        kernel.dispatch(kernel.state.tr.delete(at.pos, at.pos + at.node.nodeSize)); // the plugin forgets the upload
      else manager?.forget(id);
      return at !== null;
    },
    get: (id) => manager?.get(id),
    list: () => manager?.list() ?? [],
    pending: () => manager?.pending() ?? 0,
    stateOf(id) {
      const record = manager?.get(id);
      if (!record) return bridge.resuming ? "uploading" : "interrupted";
      return record.status === "done"
        ? "done"
        : record.status === "failed" || record.status === "aborted"
          ? "failed"
          : "uploading";
    },
    resume: () => resume(),
    async attachFile(id, file) {
      const kernel = deps.kernel();
      const at = kernel ? findUploadNode(kernel.state.doc, id) : null;
      if (!manager || !at || !deps.canEdit()) return false;
      const result = await manager.attach(id, file as FileLike & Blob, {
        allowed,
        kind: at.node.type.name as UploadKind, // as-ok: only media nodes carry an uploadId
      }); // as-ok: File is a Blob
      if (!result.ok) {
        const { REASON_KEY } = await import("../uploads/intake.ts"); // already here: the check came from it
        refused(result.reason, REASON_KEY[result.reason], result.name);
        return false;
      }
      refresh();
      return true;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };

  /** The persisted-upload resume pass (EC-STO-12). */
  async function resume(): Promise<ResumeResult> {
    const persist = deps.settings?.persist;
    const kernel = deps.kernel();
    const none: ResumeResult = { resumed: 0, missing: 0, discarded: 0 };
    if (!manager || !persist || !kernel) return none;
    bridge.resuming = true;
    refresh();
    try {
      const { restoreUploads } = await import("../uploads/intake.ts");
      return await restoreUploads(manager, persist, kernel.state.doc);
    } finally {
      bridge.resuming = false;
      refresh();
    }
  }
  if (deps.settings?.persist && manager) queueMicrotask(() => void resume());
  return {
    api,
    place: dropPoint,
    dispose() {
      off?.();
      manager?.dispose();
      listeners.clear();
      bridge.manager = null;
      bridge.onDeleted = null;
    },
  };
}
