import type { ResumeResult, UploadSettings } from "../editor/uploads-api.ts";
import type { ProseNode } from "../kernel/index.ts";
import type { UploadManager } from "./manager.ts";

/** Re-queue the kept files whose placeholders are in `doc`, and drop the ones nobody came back for. */
export async function restoreUploads(
  manager: UploadManager,
  { store, maxAgeMs = 7 * 24 * 3600 * 1000 }: NonNullable<UploadSettings["persist"]>,
  doc: ProseNode,
): Promise<ResumeResult> {
  const wanted = new Set<string>();
  doc.descendants((node) => {
    const id = node.attrs["uploadId"];
    if (typeof id === "string") wanted.add(id);
    return !node.isTextblock;
  });
  let resumed = 0;
  let discarded = 0;
  const kept = new Set<string>();
  for (const id of await store.list()) {
    const entry = await store.get(id).catch(() => null);
    if (!entry) continue;
    kept.add(id);
    if (wanted.has(id) && !manager.get(id)) {
      if (manager.restore(id, entry.blob, entry.meta)) resumed += 1;
    } else if (!wanted.has(id) && Date.now() - entry.savedAt > maxAgeMs) {
      await store.delete(id).catch(() => undefined);
      discarded += 1;
    }
  }
  const missing = [...wanted].filter((id) => !kept.has(id) && !manager.get(id)).length;
  return { resumed, missing, discarded };
}
