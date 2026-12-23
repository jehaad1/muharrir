import type { InsertFilesResult, MeasureFile } from "../editor/uploads-api.ts";
import { insertBlocks, selectionAt } from "../features/behaviors/insert-block.ts";
import type { MessageKey } from "../i18n/types.ts";
import { closeHistory, type Kernel, type ProseNode } from "../kernel/index.ts";
import type { UploadManager } from "./manager.ts";
import type { FileLike, RejectReason, UploadKind, UploadMeta } from "./types.ts";

/** What is said of a file that was not taken. */
export const REASON_KEY: Readonly<Record<RejectReason, MessageKey>> = {
  empty: "upload.empty",
  "too-large": "upload.tooLarge",
  "type-not-allowed": "upload.typeNotAllowed",
  "type-mismatch": "upload.typeMismatch",
  disabled: "upload.disabled",
};

function placeholder(kernel: Kernel, meta: UploadMeta, id: string): ProseNode | null {
  const type = kernel.state.schema.nodes[meta.kind];
  if (!type) return null;
  const ratio = meta.width && meta.height ? meta.width / meta.height : null;
  const attrs: Record<string, unknown> =
    meta.kind === "file"
      ? { uploadId: id, name: meta.name, size: meta.size, mime: meta.mime }
      : {
          uploadId: id,
          ...(ratio ? { aspectRatio: ratio } : {}),
          ...(meta.kind === "image" && meta.width && meta.height
            ? { naturalWidth: meta.width, naturalHeight: meta.height }
            : {}),
        };
  return type.createAndFill(attrs);
}

/** Check `files`, put one placeholder per accepted file in the document as one undo step, and start them. */
export async function insertUploads(
  manager: UploadManager,
  files: readonly File[],
  to: {
    readonly pos?: number;
    readonly before?: boolean;
    readonly allowed: ReadonlySet<UploadKind>;
    readonly measure: MeasureFile | undefined;
    readonly kernel: () => Kernel | null;
    /** Tell the person why a file was not taken. */
    readonly refused: (reason: RejectReason, key: MessageKey, name: string) => void;
  },
): Promise<InsertFilesResult> {
  const result = {
    inserted: [] as InsertFilesResult["inserted"][number][],
    rejected: [] as InsertFilesResult["rejected"][number][],
  };
  const offered = await Promise.all(
    files.map(async (file) => {
      const dims = await to.measure?.(file, "image").catch(() => null);
      return manager.enqueue(file as FileLike & Blob, {
        allowed: to.allowed,
        ...(dims ? { dimensions: dims } : {}),
      }); // as-ok: File is a Blob
    }),
  );
  const kernel = to.kernel();
  const nodes: ProseNode[] = [];
  for (const r of offered) {
    if (!r.ok) {
      result.rejected.push({ name: r.name, reason: r.reason });
      to.refused(r.reason, REASON_KEY[r.reason], r.name);
      continue;
    }
    const node = kernel ? placeholder(kernel, r.meta, r.id) : null;
    if (node) {
      nodes.push(node);
      result.inserted.push({ id: r.id, name: r.meta.name, kind: r.meta.kind });
    } else manager.forget(r.id);
  }
  if (!kernel || nodes.length === 0) return result;
  if (to.pos !== undefined) {
    const doc = kernel.state.doc;
    const at = Math.max(0, Math.min(doc.content.size, to.pos));
    kernel.dispatch(kernel.state.tr.setSelection(selectionAt(doc, at)));
  }
  kernel.dispatch(closeHistory(kernel.state.tr)); // one undo step for the batch, separate from typing
  const inserted = insertBlocks(nodes, to.before)(kernel.state, (tr) => {
    kernel.dispatch(tr);
  });
  if (!inserted) {
    for (const i of result.inserted) manager.forget(i.id);
    return { inserted: [], rejected: result.rejected };
  }
  return result;
}
