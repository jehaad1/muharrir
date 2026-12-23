import type { UploadKind } from "./types.ts";

/** What the leading bytes say a file is. */
export interface Sniffed {
  readonly mime: string;
  readonly kind: UploadKind;
}

const startsWith = (b: Uint8Array, sig: readonly number[], at = 0): boolean =>
  sig.every((v, i) => b[at + i] === v);
const ascii = (b: Uint8Array, at: number, len: number): string =>
  String.fromCharCode(...b.slice(at, at + len));

// module-state-ok: immutable signature table
const SIGNATURES: readonly { readonly sig: readonly number[]; readonly result: Sniffed }[] = [
  {
    sig: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    result: { mime: "image/png", kind: "image" },
  },
  { sig: [0xff, 0xd8, 0xff], result: { mime: "image/jpeg", kind: "image" } },
  { sig: [0x1a, 0x45, 0xdf, 0xa3], result: { mime: "video/webm", kind: "video" } },
  { sig: [0x25, 0x50, 0x44, 0x46], result: { mime: "application/pdf", kind: "file" } },
  { sig: [0x50, 0x4b, 0x03, 0x04], result: { mime: "application/zip", kind: "file" } },
];

function riff(bytes: Uint8Array): Sniffed | null {
  switch (ascii(bytes, 8, 4)) {
    case "WEBP":
      return { mime: "image/webp", kind: "image" };
    case "WAVE":
      return { mime: "audio/wav", kind: "audio" };
    case "AVI ":
      return { mime: "video/x-msvideo", kind: "video" };
    default:
      return null;
  }
}

function isoBmff(bytes: Uint8Array): Sniffed {
  const brand = ascii(bytes, 8, 4);
  if (brand === "avif" || brand === "avis") return { mime: "image/avif", kind: "image" };
  if (/^(heic|heix|mif1)/.test(brand)) return { mime: "image/heic", kind: "image" };
  if (brand.startsWith("M4A") || brand === "M4B ") return { mime: "audio/mp4", kind: "audio" };
  if (brand === "qt  ") return { mime: "video/quicktime", kind: "video" };
  return { mime: "video/mp4", kind: "video" };
}

/**
 * Identify a file from its first bytes (`docs/internals/edge-cases.md EC-MED-02`): the browser's `type` is a hint an attacker or a broken
 * OS controls. `null` means "not recognized" (plain files such as text/CSV are accepted as `file` with their declared
 * type; images/video/audio must match a signature).
 * @example
 * ```tsx
 * import { sniff } from "@muharrir/core";
 *
 * sniff(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))?.mime; // "image/png"
 * ```
 */
export function sniff(bytes: Uint8Array): Sniffed | null {
  for (const rule of SIGNATURES) if (startsWith(bytes, rule.sig)) return rule.result;
  const head = ascii(bytes, 0, 6);
  if (head === "GIF87a" || head === "GIF89a") return { mime: "image/gif", kind: "image" };
  const container =
    ascii(bytes, 0, 4) === "RIFF"
      ? riff(bytes)
      : ascii(bytes, 4, 4) === "ftyp"
        ? isoBmff(bytes)
        : null;
  if (container) return container;
  if (ascii(bytes, 0, 4) === "OggS") return { mime: "audio/ogg", kind: "audio" };
  if (ascii(bytes, 0, 4) === "fLaC") return { mime: "audio/flac", kind: "audio" };
  if (ascii(bytes, 0, 3) === "ID3" || (bytes[0] === 0xff && ((bytes[1] ?? 0) & 0xe0) === 0xe0))
    return { mime: "audio/mpeg", kind: "audio" };
  // SVG is text: only an `<svg` root counts, and it is only ever shown through <img> (EC-MED-08).
  const text = new TextDecoder("utf-8", { fatal: false })
    .decode(bytes.slice(0, 512))
    .trimStart()
    .toLowerCase();
  return text.startsWith("<svg") || (text.startsWith("<?xml") && text.includes("<svg"))
    ? { mime: "image/svg+xml", kind: "image" }
    : null;
}

/** Executable / script containers refused whatever the extension says (a cheap, conservative deny list). */
export function isDangerous(bytes: Uint8Array): boolean {
  return (
    startsWith(bytes, [0x4d, 0x5a]) || // PE (Windows exe/dll)
    startsWith(bytes, [0x7f, 0x45, 0x4c, 0x46]) || // ELF
    startsWith(bytes, [0xcf, 0xfa, 0xed, 0xfe]) || // Mach-O
    startsWith(bytes, [0xca, 0xfe, 0xba, 0xbe]) // Mach-O fat / Java class
  );
}

/** Script-capable constructs in an SVG: shown through `<img>` they are inert, opened as a document they run. */
// module-state-ok: immutable pattern, only used with `test` (no `g` flag, so no lastIndex state)
const ACTIVE_SVG =
  /<\s*(?:script|foreignObject|iframe|embed|object|animate|set|handler)\b|\son[a-z]+\s*=|(?:javascript|vbscript):|data:text\/html|<!ENTITY/i;

/** `true` when the SVG text contains anything that can execute (EC-SEC-09). */
export const isActiveSvg = (text: string): boolean => ACTIVE_SVG.test(text);

/** Declared types a browser executes or renders as a page: never kept as the file's type, so it downloads instead. */
// module-state-ok: immutable lookup
const ACTIVE_TYPES: ReadonlySet<string> = new Set([
  "text/html",
  "application/xhtml+xml",
  "text/javascript",
  "application/javascript",
  "application/x-javascript",
  "text/xml",
  "application/xml",
  "text/xsl",
  "application/x-msdownload",
  "application/x-sh",
]);

/** The type a file is stored and served as: active content types become `application/octet-stream` (EC-SEC-09). */
export const safeMime = (declared: string): string =>
  ACTIVE_TYPES.has(declared.split(";")[0]?.trim() ?? "") ? "application/octet-stream" : declared;
