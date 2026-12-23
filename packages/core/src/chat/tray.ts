import { createIdGenerator } from "../ids/generate.ts";
import { createUploadManager, type UploadManager } from "../uploads/manager.ts";
import type { RejectReason, Transport, Uploader, UploadRecord } from "../uploads/types.ts";
import type { ChatAttachment, TrayItem } from "./types.ts";

/** Why a file did not enter the tray. */
export type TrayReject = RejectReason | "too-many" | "unavailable";

/** The attachments tray: files are NOT inline media, they travel beside the message (`docs/internals/profiles.md §3`). */
export interface AttachmentTray {
  /** Stable snapshot until an item changes. */
  items(): readonly TrayItem[];
  addFiles(files: readonly File[]): Promise<{
    readonly added: number;
    readonly rejected: readonly { readonly name: string; readonly reason: TrayReject }[];
  }>;
  remove(id: string): void;
  retry(id: string): boolean;
  /** Uploaded files in tray order. */
  done(): readonly ChatAttachment[];
  /** Resolves when no upload is queued or running. */
  settled(): Promise<void>;
  pending(): number;
  failed(): number;
  clear(): void;
  subscribe(listener: () => void): () => void;
  dispose(): void;
}

/** Create a tray bound to the host's uploader (without one every file is rejected as `unavailable`). */
export function createAttachmentTray(options: {
  readonly uploader: Uploader | undefined;
  readonly transport: Transport | undefined;
  readonly max: number;
}): AttachmentTray {
  const newId = createIdGenerator();
  const manager: UploadManager | null = options.uploader
    ? createUploadManager({
        uploader: options.uploader,
        newId,
        ...(options.transport ? { transport: options.transport } : {}),
      })
    : null;
  /** Insertion order of accepted uploads that are still in the tray. */
  let order: string[] = [];
  const listeners = new Set<() => void>();
  let snapshot: readonly TrayItem[] | null = null;
  const changed = (): void => {
    snapshot = null;
    for (const l of [...listeners]) l();
  };
  const off = manager?.subscribe(changed);
  const item = (r: UploadRecord): TrayItem => ({
    id: r.id,
    name: r.meta.name,
    size: r.meta.size,
    kind: r.meta.kind,
    status:
      r.status === "done"
        ? "done"
        : r.status === "failed" || r.status === "aborted"
          ? "failed"
          : "uploading",
    progress: r.status === "done" ? 1 : r.total > 0 ? Math.min(1, r.loaded / r.total) : 0,
    error: r.error,
  });
  const records = (): UploadRecord[] =>
    order.flatMap((id) => {
      const r = manager?.get(id);
      return r ? [r] : [];
    });
  return {
    items() {
      snapshot ??= records().map(item);
      return snapshot;
    },
    async addFiles(files) {
      const rejected: { name: string; reason: TrayReject }[] = [];
      let added = 0;
      for (const file of files) {
        if (!manager) {
          rejected.push({ name: file.name, reason: "unavailable" });
          continue;
        }
        if (order.length >= options.max) {
          rejected.push({ name: file.name, reason: "too-many" });
          continue;
        }
        const out = await manager.enqueue(file, {
          allowed: new Set(["image", "video", "audio", "file"]),
        });
        if (out.ok) {
          order = [...order, out.id];
          added++;
        } else rejected.push({ name: out.name, reason: out.reason });
      }
      changed();
      return { added, rejected };
    },
    remove(id) {
      manager?.abort(id);
      manager?.forget(id);
      order = order.filter((x) => x !== id);
      changed();
    },
    retry: (id) => manager?.retry(id) ?? false,
    done: () =>
      records().flatMap((r) =>
        r.status === "done" && r.url
          ? [
              {
                id: r.id,
                name: r.meta.name,
                size: r.meta.size,
                mime: r.meta.mime,
                kind: r.meta.kind,
                url: r.url,
              },
            ]
          : [],
      ),
    settled() {
      if (!manager || manager.pending() === 0) return Promise.resolve();
      return new Promise<void>((resolve) => {
        const stop = manager.subscribe(() => {
          if (manager.pending() === 0) {
            stop();
            resolve();
          }
        });
      });
    },
    pending: () => manager?.pending() ?? 0,
    failed: () => records().filter((r) => r.status === "failed" || r.status === "aborted").length,
    clear() {
      for (const id of order) {
        manager?.abort(id);
        manager?.forget(id);
      }
      order = [];
      changed();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispose() {
      off?.();
      manager?.abortAll();
      manager?.dispose();
      listeners.clear();
    },
  };
}
