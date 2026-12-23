import { readBytes } from "./bytes.ts";
import { isActiveSvg, isDangerous, safeMime, sniff } from "./sniff.ts";
import type { FileLike, KindLimit, RejectReason, UploadKind } from "./types.ts";

const SNIFF_BYTES = 512;
/** An SVG is read whole to look for script; a larger one is not an icon or a diagram. */
const SVG_SCAN_BYTES = 2 * 1024 * 1024;

/** A file that passed the checks: what it really is. */
export interface Checked {
  readonly ok: true;
  readonly kind: UploadKind;
  readonly mime: string;
}

const accepts = (patterns: readonly string[], mime: string): boolean =>
  patterns.some(
    (p) => p === "*" || p === mime || (p.endsWith("/*") && mime.startsWith(p.slice(0, -1))),
  );

/**
 * Decide what a file really is and whether the editor takes it (EC-MED-02/05/06): empty files, content sniffing,
 * dangerous types, a declared type that lies, kinds the editor cannot hold (degraded to `file` when possible) and the
 * per-kind size and type limits.
 */
export async function validateFile(
  file: FileLike & Blob,
  allowed: ReadonlySet<UploadKind>,
  limitFor: (kind: UploadKind) => KindLimit,
): Promise<Checked | { readonly ok: false; readonly reason: RejectReason }> {
  if (file.size === 0) return { ok: false, reason: "empty" };
  const bytes = new Uint8Array(await readBytes(file.slice(0, SNIFF_BYTES)));
  if (isDangerous(bytes)) return { ok: false, reason: "type-not-allowed" };
  const found = sniff(bytes);
  const declared = file.type.toLowerCase();
  // A file that claims to be an image but whose bytes are not one is refused, not demoted (EC-MED-02).
  if (!found && declared.startsWith("image/")) return { ok: false, reason: "type-mismatch" };
  if (
    found &&
    /^(image|video|audio)\//.test(declared) &&
    !declared.startsWith(`${found.kind}/`) &&
    found.kind !== "file"
  )
    return { ok: false, reason: "type-mismatch" };
  if (found?.mime === "image/svg+xml") {
    if (file.size > SVG_SCAN_BYTES) return { ok: false, reason: "too-large" };
    const text = new TextDecoder().decode(await readBytes(file));
    if (isActiveSvg(text)) return { ok: false, reason: "type-not-allowed" };
  }
  let kind: UploadKind = found?.kind ?? "file";
  const mime = found?.mime ?? safeMime(declared || "application/octet-stream");
  if (!allowed.has(kind)) {
    if (!allowed.has("file")) return { ok: false, reason: "disabled" };
    kind = "file";
  }
  const limit = limitFor(kind);
  if (file.size > limit.maxBytes) return { ok: false, reason: "too-large" };
  if (!accepts(limit.accept, mime)) return { ok: false, reason: "type-not-allowed" };
  return { ok: true, kind, mime };
}
