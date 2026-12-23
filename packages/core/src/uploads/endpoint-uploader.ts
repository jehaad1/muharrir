import { MuharrirError } from "../internal/errors.ts";
import type { SignedUpload, Uploader, UploadMeta } from "./types.ts";

/** Options of {@link createEndpointUploader}. */
export interface EndpointUploaderOptions {
  /**
   * The host route that signs uploads (Next.js route handler, Convex action, …). It receives `POST` with the
   * {@link UploadMeta} as JSON and answers with a {@link SignedUpload}. The R2/S3 credentials stay on that server.
   */
  readonly endpoint: string;
  /** Extra headers for the sign request (e.g. an auth token). Never put storage credentials here. */
  readonly headers?:
    | Readonly<Record<string, string>>
    | (() => Promise<Readonly<Record<string, string>>>);
  readonly fetch?: typeof globalThis.fetch;
  readonly limits?: Uploader["limits"];
  readonly concurrency?: number;
  /** Allow `http:` signed URLs (local development against MinIO / `wrangler dev`). Default false. */
  readonly allowInsecure?: boolean;
}

const isHttps = (url: string, insecure: boolean): boolean => {
  try {
    const u = new URL(url);
    return u.protocol === "https:" || (insecure && u.protocol === "http:");
  } catch {
    return false;
  }
};

function parseSigned(body: unknown, insecure: boolean): SignedUpload {
  const o = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>; // as-ok: validated below
  const url = o["url"];
  const publicUrl = o["publicUrl"];
  if (typeof url !== "string" || typeof publicUrl !== "string")
    throw new MuharrirError("E_IO", "The sign endpoint must return { url, publicUrl }.");
  // The signed URL receives the user's file: never accept a non-HTTPS or script URL from a (possibly spoofed) response.
  if (!isHttps(url, insecure) || !(isHttps(publicUrl, insecure) || publicUrl.startsWith("/")))
    throw new MuharrirError("E_IO", "The sign endpoint returned a URL that is not allowed.");
  const method = o["method"] === "POST" ? "POST" : "PUT";
  const headers = o["headers"];
  const fields = o["fields"];
  const strings = (v: unknown): Record<string, string> | undefined =>
    typeof v === "object" && v !== null
      ? Object.fromEntries(
          Object.entries(v).filter(([, x]) => typeof x === "string") as [string, string][],
        ) // as-ok: filtered to strings
      : undefined;
  return {
    url,
    publicUrl,
    method,
    ...(strings(headers) ? { headers: strings(headers) } : {}),
    ...(strings(fields) ? { fields: strings(fields) } : {}),
  } as SignedUpload; // as-ok: optional keys added only when defined
}

/**
 * An {@link Uploader} for the usual setup: a host endpoint signs a pre-signed `PUT` (Cloudflare R2, S3, MinIO, GCS
 * via S3 interop), the browser sends the bytes straight to storage. See `docs/recipes/uploads-r2.md` for the server
 * side.
 * @example
 * ```tsx
 * import { createEditor, createEndpointUploader } from "@muharrir/core";
 *
 * const uploader = createEndpointUploader({ endpoint: "/api/upload" });
 * createEditor({ preset: "blocks", uploader });
 * ```
 */
export function createEndpointUploader(options: EndpointUploaderOptions): Uploader {
  const doFetch = options.fetch ?? globalThis.fetch.bind(globalThis);
  return {
    ...(options.limits ? { limits: options.limits } : {}),
    ...(options.concurrency ? { concurrency: options.concurrency } : {}),
    async sign(meta: UploadMeta, { signal }) {
      const extra =
        typeof options.headers === "function" ? await options.headers() : (options.headers ?? {});
      const res = await doFetch(options.endpoint, {
        method: "POST",
        headers: { "content-type": "application/json", ...extra },
        body: JSON.stringify(meta),
        signal,
      });
      if (!res.ok)
        throw new MuharrirError("E_IO", `The sign endpoint answered ${res.status}.`, {
          status: res.status,
        });
      return parseSigned(await res.json(), options.allowInsecure === true);
    },
  };
}
