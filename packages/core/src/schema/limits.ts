/** Content limits (`docs/internals/schema.md §11`); defaults make abuse non-fatal. */
export interface Limits {
  readonly maxBlocks: number;
  readonly maxDepth: number;
  readonly maxCharacters: number;
  readonly maxJsonBytes: number;
}

/** Default limits. */
export const DEFAULT_LIMITS: Limits = {
  maxBlocks: 200_000,
  maxDepth: 32,
  maxCharacters: 10_000_000,
  maxJsonBytes: 64 * 1024 * 1024,
};

/** Merge partial limits over the defaults. */
export function resolveLimits(partial?: Partial<Limits>): Limits {
  return { ...DEFAULT_LIMITS, ...partial };
}
