import type { BlobStore } from "./blob-store.ts";
import type {
  EnqueueResult,
  FileLike,
  KindLimit,
  RejectReason,
  Transport,
  UploadEvent,
  Uploader,
  UploadId,
  UploadKind,
  UploadMeta,
  UploadRecord,
} from "./types.ts";
import type { Checked } from "./validate.ts";

type Intake = typeof import("./intake.ts");

// module-state-ok: immutable defaults (docs/internals/schema.md §9: 25 MB images / 500 MB video / 100 MB files)
const DEFAULT_LIMITS: Readonly<Record<UploadKind, KindLimit>> = {
  image: { maxBytes: 25 * 1024 * 1024, accept: ["image/*"] },
  video: { maxBytes: 500 * 1024 * 1024, accept: ["video/*"] },
  audio: { maxBytes: 100 * 1024 * 1024, accept: ["audio/*"] },
  file: { maxBytes: 100 * 1024 * 1024, accept: ["*"] },
};

/** Options of {@link createUploadManager}. */
export interface UploadManagerOptions {
  readonly uploader: Uploader;
  readonly transport?: Transport;
  /** Fresh id (same generator as block ids). */
  readonly newId: () => string;
  readonly now?: () => Date;
  /** Keep unfinished uploads' bytes across reloads (EC-STO-12). */
  readonly persist?: { readonly store: BlobStore; readonly maxBytes: number };
}

/** Per-call options of `enqueue`. */
export interface EnqueueOptions {
  /** Kinds the editor can hold (disabled features degrade to `file`, or reject when `file` is off too). */
  readonly allowed: ReadonlySet<UploadKind>;
  /** Pixel size / duration measured by the host (`beforeUpload`). */
  readonly dimensions?: {
    readonly width?: number;
    readonly height?: number;
    readonly durationMs?: number;
  };
}

/** The queue behind `editor.uploads`. DOM-free; the network is the injected transport. */
export interface UploadManager {
  enqueue(file: FileLike & Blob, options: EnqueueOptions): Promise<EnqueueResult>;
  /** Give an interrupted placeholder (`id`) the file the person picked again; same checks as `enqueue`. */
  attach(
    id: string,
    file: FileLike & Blob,
    options: EnqueueOptions & { readonly kind?: UploadKind },
  ): Promise<EnqueueResult>;
  /** Re-queue a persisted file under its original id (the placeholder it belongs to). `false` when `id` is in use. */
  restore(id: string, blob: Blob, meta: UploadMeta): boolean;
  get(id: string): UploadRecord | undefined;
  list(): readonly UploadRecord[];
  /** Retry a `failed`/`aborted` upload from the bytes kept in memory. */
  retry(id: string): boolean;
  abort(id: string): boolean;
  abortAll(): void;
  /** Abort and drop an upload (its placeholder was deleted): the bytes kept for retry are released. */
  forget(id: string): void;
  /** Final URL of a finished upload (survives undo/redo so a restored placeholder can be completed, EC-MED-12). */
  finalUrl(id: string): string | null;
  /** The upload is queued/running/failed-but-retryable: a placeholder bound to it is NOT an orphan. */
  isLive(id: string): boolean;
  /** Pending (queued, signing, uploading) count — the unsaved-work guard. */
  pending(): number;
  subscribe(listener: (event: UploadEvent) => void): () => void;
  dispose(): void;
}

interface Entry {
  record: UploadRecord;
  readonly file: Blob;
  controller: AbortController | null;
}

/** Create the manager. */
export function createUploadManager(options: UploadManagerOptions): UploadManager {
  const { uploader, newId } = options;
  const now = options.now ?? ((): Date => new Date());
  const concurrency = Math.max(1, uploader.concurrency ?? 3);
  const entries = new Map<string, Entry>();
  const queue: string[] = [];
  const listeners = new Set<(event: UploadEvent) => void>();
  let running = 0;
  let tools: Intake | null = null;
  const intake = async (): Promise<Intake> => (tools ??= await import("./intake.ts"));
  let disposed = false;
  // `list()` is a snapshot for `useSyncExternalStore`: the same array until something changes.
  let snapshot: readonly UploadRecord[] | null = null;

  const emit = (type: UploadEvent["type"], record: UploadRecord): void => {
    for (const l of [...listeners]) l({ type, record });
  };
  const update = (entry: Entry, patch: Partial<UploadRecord>): UploadRecord => {
    entry.record = { ...entry.record, ...patch };
    snapshot = null;
    return entry.record;
  };
  const limitFor = (kind: UploadKind): KindLimit => ({
    ...DEFAULT_LIMITS[kind],
    ...(uploader.limits?.[kind] ?? {}),
  });

  const persist = options.persist;
  /** Best-effort durable copy of the bytes (EC-STO-12); too big or refused by the browser → the upload still runs. */
  const keepCopy = (id: string, file: Blob, meta: UploadMeta): void => {
    if (!persist || file.size > persist.maxBytes) return;
    void persist.store.put(id, { blob: file, meta, savedAt: now().getTime() }).then(
      () => {
        const entry = entries.get(id);
        if (entry) update(entry, { persisted: true });
      },
      () => undefined,
    );
  };
  const dropCopy = (id: string): void => {
    void persist?.store.delete(id).catch(() => undefined);
  };

  const run = async (entry: Entry): Promise<void> => {
    const controller = new AbortController();
    entry.controller = controller;
    emit("start", update(entry, { status: "signing", loaded: 0, error: null }));
    try {
      // Already here for a file that was just checked: its request starts at once.
      const { sendFile } = tools ?? (await intake());
      const { signal } = controller;
      if (signal.aborted) throw signal.reason;
      const url = await sendFile({
        uploader,
        transport: options.transport,
        file: entry.file,
        signal,
        record: () => entry.record,
        update: (patch) => update(entry, patch),
        progress: (loaded, total) =>
          emit("progress", update(entry, { loaded, total: total || entry.record.meta.size })),
      });
      dropCopy(entry.record.id);
      emit(
        "done",
        update(entry, {
          status: "done",
          url,
          loaded: entry.record.meta.size,
          total: entry.record.meta.size,
        }),
      );
    } catch (error) {
      if (controller.signal.aborted) emit("abort", update(entry, { status: "aborted" }));
      else
        emit(
          "error",
          update(entry, {
            status: "failed",
            error: error instanceof Error ? error.message : String(error),
          }),
        );
    } finally {
      entry.controller = null;
    }
  };

  const pump = (): void => {
    while (!disposed && running < concurrency) {
      const id = queue.shift();
      if (id === undefined) return;
      const entry = entries.get(id);
      if (entry?.record.status !== "queued") continue;
      running++;
      void run(entry).finally(() => {
        running--;
        pump();
      });
    }
  };

  const abort = (id: string): boolean => {
    const entry = entries.get(id);
    if (!entry) return false;
    const { status } = entry.record;
    if (status === "queued") {
      queue.splice(queue.indexOf(id), 1);
      emit("abort", update(entry, { status: "aborted" }));
      return true;
    }
    if (status === "signing" || status === "uploading") {
      entry.controller?.abort();
      return true;
    }
    return false;
  };

  const metaFor = (
    { displayName, storageKey }: Intake,
    file: FileLike & Blob,
    id: UploadId,
    checked: Checked,
    dimensions: EnqueueOptions["dimensions"],
  ): UploadMeta => {
    const name = displayName(file.name, checked.mime, checked.kind, now());
    return {
      name,
      size: file.size,
      mime: checked.mime,
      kind: checked.kind,
      key: storageKey(name, checked.mime, id.slice(0, 6).toLowerCase()),
      ...(dimensions ?? {}),
    };
  };

  /** Create the record for `file` under `id`, keep a durable copy when asked to, and start it. */
  const adopt = (id: string, file: Blob, meta: UploadMeta, persistCopy = true): void => {
    const record: UploadRecord = {
      id: id as UploadId, // as-ok: the injected id factory / the placeholder's id
      status: "queued",
      meta,
      loaded: 0,
      total: file.size,
      url: null,
      error: null,
      attempts: 0,
    };
    entries.set(id, { record, file, controller: null });
    snapshot = null;
    if (persistCopy) keepCopy(id, file, meta);
    queue.push(id);
    emit("queued", record);
    pump();
  };

  const reject = (reason: RejectReason, name: string): EnqueueResult => ({
    ok: false,
    reason,
    name,
  });

  return {
    async enqueue(file, opts) {
      const checks = await intake();
      const checked = await checks.validateFile(file, opts.allowed, limitFor);
      if (!checked.ok) return reject(checked.reason, file.name);
      const id = newId() as UploadId; // as-ok: generated by the injected id factory
      const meta = metaFor(checks, file, id, checked, opts.dimensions);
      adopt(id, file, meta);
      return { ok: true, id, meta };
    },
    async attach(id, file, opts) {
      // EC-STO-12: the person re-selects the file of an interrupted placeholder (its bytes were not kept).
      const existing = entries.get(id);
      if (existing && existing.record.status !== "failed" && existing.record.status !== "aborted")
        return reject("disabled", file.name);
      const checks = await intake();
      const checked = await checks.validateFile(file, opts.allowed, limitFor);
      if (!checked.ok) return reject(checked.reason, file.name);
      if (opts.kind && checked.kind !== opts.kind) return reject("type-mismatch", file.name);
      const meta = metaFor(checks, file, id as UploadId, checked, opts.dimensions); // as-ok: the placeholder's own id
      entries.delete(id);
      adopt(id, file, meta);
      return { ok: true, id: id as UploadId, meta }; // as-ok: the placeholder's own id
    },
    restore(id, blob, meta) {
      // A persisted file comes back as the same upload (same id, same placeholder): no re-validation, it passed once.
      if (entries.has(id)) return false;
      adopt(id, blob, meta, false);
      return true;
    },
    get: (id) => entries.get(id)?.record,
    list: () => (snapshot ??= [...entries.values()].map((e) => e.record)),
    retry(id) {
      const entry = entries.get(id);
      if (!entry || (entry.record.status !== "failed" && entry.record.status !== "aborted"))
        return false;
      update(entry, { status: "queued", attempts: 0, error: null });
      queue.push(id);
      emit("queued", entry.record);
      pump();
      return true;
    },
    abort,
    abortAll() {
      for (const id of [...entries.keys()]) abort(id);
    },
    forget(id) {
      abort(id);
      entries.delete(id);
      snapshot = null;
      dropCopy(id);
    },
    finalUrl: (id) => {
      const r = entries.get(id)?.record;
      return r?.status === "done" ? r.url : null;
    },
    isLive: (id) => {
      const s = entries.get(id)?.record.status;
      return (
        s === "queued" || s === "signing" || s === "uploading" || s === "failed" || s === "aborted"
      );
    },
    pending: () =>
      [...entries.values()].filter((e) =>
        ["queued", "signing", "uploading"].includes(e.record.status),
      ).length,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispose() {
      disposed = true;
      for (const e of entries.values()) e.controller?.abort();
      listeners.clear();
    },
  };
}
