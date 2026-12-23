import type { Rng } from "../internal/env.ts";
import { systemRng } from "../internal/env.ts";

/** Branded 12-character block identifier (`[0-9A-Za-z]{12}`). */
export type BlockId = string & { readonly __brand: "BlockId" };

const ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const ID_PATTERN = /^[0-9A-Za-z]{12}$/;

/** Length of every block id. */
export const BLOCK_ID_LENGTH = 12;

/** The ONE audited cast: validate a raw string as a {@link BlockId}. */
export function asBlockId(value: string): BlockId | null {
  return ID_PATTERN.test(value) ? (value as BlockId) : null; // as-ok: validated by ID_PATTERN
}

/** True when `value` is a syntactically valid block id. */
export function isBlockId(value: unknown): value is BlockId {
  return typeof value === "string" && ID_PATTERN.test(value);
}

/** Create an id generator; each call returns a fresh 12-char id (62^12 ≈ 3.2e21 space). */
export function createIdGenerator(rng: Rng = systemRng()): () => BlockId {
  return () => {
    let out = "";
    for (let i = 0; i < BLOCK_ID_LENGTH; i++) out += ALPHABET.charAt(Math.floor(rng() * 62));
    return out as BlockId; // as-ok: constructed from the id alphabet
  };
}
