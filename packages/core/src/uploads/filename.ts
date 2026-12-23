import type { UploadKind } from "./types.ts";

// module-state-ok: immutable lookup
const EXT: Readonly<Record<string, string>> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/avif": "avif",
  "image/heic": "heic",
  "image/svg+xml": "svg",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
  "audio/mpeg": "mp3",
  "audio/ogg": "ogg",
  "audio/wav": "wav",
  "audio/mp4": "m4a",
  "audio/flac": "flac",
  "application/pdf": "pdf",
  "application/zip": "zip",
  "text/plain": "txt",
  "text/csv": "csv",
};

// module-state-ok: immutable pattern used with `replace` only (global flag resets lastIndex)
// biome-ignore lint/suspicious/noControlCharactersInRegex: matching control characters is the point
const UNSAFE_NAME_CHARS = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g;

/** File extension for a MIME type (`null` when unknown). */
export const extensionOf = (mime: string): string | null => EXT[mime] ?? null;

const stamp = (d: Date): string =>
  `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}-${String(d.getHours()).padStart(2, "0")}${String(d.getMinutes()).padStart(2, "0")}${String(d.getSeconds()).padStart(2, "0")}`;

/**
 * The name shown to the user: exactly what the OS gave us (no NFC, no trimming of Arabic/emoji — user text is never
 * rewritten), except that an empty/generic clipboard name becomes `image-<timestamp>.png` (EC-MED-02) and a missing
 * extension is added from the MIME type (EC-MED-06).
 */
export function displayName(rawName: string, mime: string, kind: UploadKind, now: Date): string {
  // Control and bidi-override characters are not part of a name anyone typed: they spoof extensions
  // ("invoice\u202Efdp.exe" reads "invoiceexe.pdf") and hide text. Everything else is kept exactly (EC-SEC-09).
  const name = rawName.replace(UNSAFE_NAME_CHARS, "");
  const ext = extensionOf(mime);
  const generic = name === "" || /^image\.(png|jpe?g|gif|webp)$/i.test(name);
  if (generic) return `${kind === "image" ? "image" : kind}-${stamp(now)}${ext ? `.${ext}` : ""}`;
  return ext && !/\.[A-Za-z0-9]{1,8}$/.test(name) ? `${name}.${ext}` : name;
}

/**
 * A key that is safe in object storage and URLs: ASCII slug of the base name, the extension, and a random suffix so
 * duplicates never collide. Path separators, `..`, control and bidi characters never survive; Arabic/emoji names slug
 * to `file` (the display name keeps them).
 */
export function storageKey(name: string, mime: string, suffix: string): string {
  const dot = name.lastIndexOf(".");
  const ext = (dot > 0 ? name.slice(dot + 1) : (extensionOf(mime) ?? ""))
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .slice(0, 8);
  const base = (dot > 0 ? name.slice(0, dot) : name)
    .normalize("NFKD")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/\.{2,}/g, ".")
    .replace(/^[-.]+|[-.]+$/g, "")
    .slice(0, 80);
  return `${base || "file"}-${suffix}${ext ? `.${ext}` : ""}`;
}
