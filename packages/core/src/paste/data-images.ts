/** Decoding of base64 images pasted as HTML (EC-MED-03). Loaded on demand: most pastes contain none. */
const MAX_IMAGES = 20;
const MAX_ENCODED = 14_000_000; // ≈ 10 MB of bytes

interface Win {
  readonly atob: (s: string) => string;
  readonly File: typeof File;
  readonly Uint8Array: typeof Uint8Array;
}

/** Decode `data:image/…;base64,…` URLs into `File`s for the upload manager; oversized/undecodable ones are skipped. */
export function filesFromDataUrls(
  urls: readonly string[],
  win: Win,
): { files: File[]; skipped: number } {
  const files: File[] = [];
  let skipped = 0;
  for (const url of urls.slice(0, MAX_IMAGES)) {
    const mime = url.slice(5, url.indexOf(";"));
    const b64 = url.slice(url.indexOf(",") + 1).replace(/\s+/g, "");
    try {
      if (b64.length > MAX_ENCODED) throw new Error("too large");
      const bin = win.atob(b64);
      const bytes = new win.Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      files.push(
        new win.File(
          [bytes],
          `pasted-${files.length + 1}.${mime === "image/jpeg" ? "jpg" : mime.slice(6)}`,
          { type: mime },
        ),
      );
    } catch {
      skipped++;
    }
  }
  return { files, skipped: skipped + Math.max(0, urls.length - MAX_IMAGES) };
}
