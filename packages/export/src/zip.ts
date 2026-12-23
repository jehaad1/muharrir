import type { ZipEntry } from "@muharrir/core";
import { crc32, MuharrirError } from "@muharrir/core";

/** Limits against hostile archives (zip bombs, path tricks). */
export interface ZipLimits {
  readonly maxEntries: number;
  readonly maxEntryBytes: number;
  readonly maxTotalBytes: number;
}

// module-state-ok: immutable defaults
export const DEFAULT_ZIP_LIMITS: ZipLimits = {
  maxEntries: 4000,
  maxEntryBytes: 64 * 1024 * 1024,
  maxTotalBytes: 256 * 1024 * 1024,
};

const decoder = new TextDecoder();

async function inflateRaw(data: Uint8Array, cap: number, path: string): Promise<Uint8Array> {
  if (typeof DecompressionStream === "undefined")
    throw new MuharrirError(
      "E_UNSUPPORTED",
      "This runtime cannot decompress ZIP entries (no DecompressionStream).",
    );
  const stream = new Blob([data as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream("deflate-raw")); // as-ok: Uint8Array is a valid BlobPart
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await nextChunk(reader, path);
    if (done) break;
    total += value.length;
    if (total > cap) {
      await reader.cancel();
      throw new MuharrirError("E_LIMIT", `ZIP entry "${path}" expands beyond ${cap} bytes.`);
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

/** The next chunk. The platform reports damaged data as a bare `TypeError`; callers are promised a `MuharrirError`. */
async function nextChunk(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  path: string,
): Promise<ReadableStreamReadResult<Uint8Array>> {
  try {
    return await reader.read();
  } catch (cause) {
    throw new MuharrirError(
      "E_SCHEMA",
      `ZIP entry "${path}" is damaged and cannot be unpacked.`,
      undefined,
      {
        cause,
      },
    );
  }
}

/**
 * Read a ZIP archive (stored or deflated entries, as every `.docx` is). Rejects ZIP64, path traversal, too many
 * entries and entries that inflate past the limits; verifies CRC-32.
 */
export async function readZipAsync(
  bytes: Uint8Array,
  limits: ZipLimits = DEFAULT_ZIP_LIMITS,
): Promise<ZipEntry[]> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65_535); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new MuharrirError("E_SCHEMA", "Not a ZIP archive (end record not found).");
  const count = view.getUint16(eocd + 10, true);
  if (count === 0xffff)
    throw new MuharrirError("E_UNSUPPORTED", "ZIP64 archives are not supported.");
  if (count > limits.maxEntries)
    throw new MuharrirError("E_LIMIT", `The archive has ${count} entries.`);
  let p = view.getUint32(eocd + 16, true);
  const out: ZipEntry[] = [];
  let total = 0;
  for (let i = 0; i < count; i++) {
    if (p + 46 > bytes.length || view.getUint32(p, true) !== 0x02014b50)
      throw new MuharrirError("E_SCHEMA", "Corrupt ZIP central directory.");
    const method = view.getUint16(p + 10, true);
    const crc = view.getUint32(p + 16, true);
    const compressed = view.getUint32(p + 20, true);
    const size = view.getUint32(p + 24, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const localAt = view.getUint32(p + 42, true);
    const path = decoder.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (path.endsWith("/")) continue;
    if (path.startsWith("/") || path.split("/").includes("..") || path.includes("\\"))
      throw new MuharrirError("E_SCHEMA", `Unsafe path in archive: "${path}".`);
    if (size > limits.maxEntryBytes)
      throw new MuharrirError("E_LIMIT", `ZIP entry "${path}" is too large.`);
    total += size;
    if (total > limits.maxTotalBytes)
      throw new MuharrirError("E_LIMIT", "The archive is too large when unpacked.");
    if (localAt + 30 > bytes.length || view.getUint32(localAt, true) !== 0x04034b50)
      throw new MuharrirError("E_SCHEMA", `Corrupt ZIP local header for "${path}".`);
    const lNameLen = view.getUint16(localAt + 26, true);
    const lExtraLen = view.getUint16(localAt + 28, true);
    const start = localAt + 30 + lNameLen + lExtraLen;
    if (start + compressed > bytes.length)
      throw new MuharrirError("E_SCHEMA", `ZIP entry "${path}" is truncated.`);
    const raw = bytes.subarray(start, start + compressed);
    let data: Uint8Array;
    if (method === 0) data = raw.slice();
    else if (method === 8) data = await inflateRaw(raw, limits.maxEntryBytes, path);
    else
      throw new MuharrirError(
        "E_UNSUPPORTED",
        `ZIP entry "${path}" uses unsupported compression ${method}.`,
      );
    if (data.length !== size || crc32(data) !== crc)
      throw new MuharrirError("E_SCHEMA", `CRC mismatch for "${path}": the archive is corrupt.`);
    out.push({ path, data });
  }
  return out;
}
