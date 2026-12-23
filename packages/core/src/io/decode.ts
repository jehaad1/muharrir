/** The text of a file's bytes and how it was obtained (EC-LSS-29). */
export interface DecodedText {
  readonly text: string;
  /** Encoding that was detected (a byte-order mark) or assumed (`utf-8`). */
  readonly encoding: "utf-8" | "utf-16le" | "utf-16be";
  /** The input was not plain UTF-8 (UTF-16, or UTF-8 with a BOM that was removed): hosts may want to tell the user. */
  readonly transcoded: boolean;
}

/**
 * Decode the bytes of a text file (JSON, HTML, Markdown): a UTF-8 BOM is removed, UTF-16 (LE/BE, by BOM) is decoded,
 * everything else is UTF-8 with U+FFFD for invalid sequences. Line endings are left alone (the loader keeps them).
 *
 * @example
 * const { text } = decodeText(new Uint8Array(await file.arrayBuffer()));
 * @since 1.0.0
 */
export function decodeText(bytes: Uint8Array): DecodedText {
  const Decoder = (
    globalThis as { TextDecoder?: new (label: string) => { decode(b: Uint8Array): string } }
  ).TextDecoder; // as-ok: capability probe (core never names DOM globals)
  if (!Decoder) throw new Error("TextDecoder is not available in this runtime.");
  const [a, b, c] = bytes;
  if (a === 0xff && b === 0xfe)
    return {
      text: new Decoder("utf-16le").decode(bytes.subarray(2)),
      encoding: "utf-16le",
      transcoded: true,
    };
  if (a === 0xfe && b === 0xff)
    return {
      text: new Decoder("utf-16be").decode(bytes.subarray(2)),
      encoding: "utf-16be",
      transcoded: true,
    };
  const bom = a === 0xef && b === 0xbb && c === 0xbf;
  return {
    text: new Decoder("utf-8").decode(bom ? bytes.subarray(3) : bytes),
    encoding: "utf-8",
    transcoded: bom,
  };
}
