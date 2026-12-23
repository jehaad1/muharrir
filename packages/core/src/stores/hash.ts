import { stableStringify } from "../internal/json.ts";

/** Fast, non-cryptographic 53-bit string hash (cyrb53). */
export function hashString(input: string, seed = 0): string {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/**
 * Content hash of a JSON value (key-order independent).
 * @example
 * ```tsx
 * import { hashJSON } from "@muharrir/core";
 *
 * const changed = hashJSON(doc) !== hashJSON(editor.getJSON());
 * ```
 */
export function hashJSON(value: unknown): string {
  return hashString(stableStringify(value));
}
