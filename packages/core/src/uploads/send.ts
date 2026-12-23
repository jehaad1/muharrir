import { isAllowedUrl } from "../schema/url-policy.ts";
import { defaultTransport } from "./transport.ts";
import type { Transport, Uploader, UploadRecord } from "./types.ts";

/** The URL of an identical existing object according to the host's `beforeUpload`, or `null` (never throws). */
async function findDuplicate(
  uploader: Uploader,
  request: Parameters<NonNullable<Uploader["beforeUpload"]>>[0],
): Promise<string | null> {
  if (!uploader.beforeUpload) return null;
  try {
    const hit = await uploader.beforeUpload(request);
    return hit && typeof hit.url === "string" && isAllowedUrl(hit.url, { allowRelative: false })
      ? hit.url
      : null;
  } catch {
    return null; // an optimization must never block the upload
  }
}

/** One upload being sent. */
export interface Sending {
  readonly uploader: Uploader;
  readonly transport: Transport | undefined;
  readonly file: Blob;
  readonly signal: AbortSignal;
  readonly record: () => UploadRecord;
  readonly update: (patch: Partial<UploadRecord>) => void;
  readonly progress: (loaded: number, total: number) => void;
}

/** Send the bytes; resolves the address they are at. */
export async function sendFile(job: Sending): Promise<string> {
  const { uploader, file, signal, record, update, progress } = job;
  const { meta, id } = record();
  const existing = await findDuplicate(uploader, { file, meta, id, signal });
  if (existing) {
    update({ deduped: true });
    return existing;
  }
  if (uploader.upload) return (await uploader.upload({ file, meta, id, signal }, progress)).url;
  // Two-step pre-signed upload. An expired URL (403) is re-signed exactly once, transparently (EC-MED-10).
  for (;;) {
    update({ status: "signing" });
    const signed = await uploader.sign(meta, { signal, id });
    update({ status: "uploading" });
    const res = await (job.transport ?? defaultTransport)(
      {
        url: signed.url,
        method: signed.method ?? "PUT",
        headers: signed.headers ?? {},
        fields: signed.fields ?? null,
        body: file,
        signal,
      },
      progress,
    );
    if (res.status >= 200 && res.status < 300) return signed.publicUrl;
    if (res.status !== 403 || record().attempts > 0) throw new Error(`HTTP ${res.status}`);
    update({ attempts: record().attempts + 1 });
  }
}
