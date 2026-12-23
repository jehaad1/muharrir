import { MuharrirError } from "../internal/errors.ts";
import { readBytes } from "./bytes.ts";

/**
 * SHA-256 of a file as lowercase hex — the natural key for an {@link import("./types.ts").Uploader.beforeUpload}
 * duplicate lookup (EC-MED-28). Needs `crypto.subtle` (every browser in a secure context, Node, workers).
 *
 * @example
 * beforeUpload: async ({ file }) => lookupByHash(await sha256Hex(file)) // → { url } | null
 * @since 1.0.0
 */
export async function sha256Hex(blob: Blob): Promise<string> {
  const subtle = (globalThis as { crypto?: { subtle?: SubtleCrypto } }).crypto?.subtle; // as-ok: optional host global
  if (!subtle)
    throw new MuharrirError("E_UNSUPPORTED", "SHA-256 needs crypto.subtle (a secure context).");
  const digest = await subtle.digest("SHA-256", await readBytes(blob));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
