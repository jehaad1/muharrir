/** Stable machine-readable error codes (documented in `docs/generated/errors`). */
export type MuharrirErrorCode =
  | "E_INTERNAL"
  | "E_INVALID_ARGUMENT"
  | "E_SCHEMA"
  | "E_UNSUPPORTED"
  | "E_LIMIT"
  | "E_NOT_FOUND"
  | "E_POLICY"
  | "E_CONFLICT"
  | "E_IO"
  | "E_FEATURE"
  | "E_STORE"
  | "E_SAVE_MISMATCH"
  | "E_NO_LEADER"
  | "E_ABORTED"
  | "E_DESTROYED"
  | "E_AI_FAILED"
  | "E_AI_RATE_LIMITED"
  | "E_AI_QUOTA"
  | "E_AI_ABORTED"
  | "E_AI_BAD_OUTPUT"
  | "E_AI_UNAUTHORIZED";

/**
 * The single error type thrown or returned by Muharrir. Expected failures use `Result`; this is for programmer errors.
 * @example
 * ```tsx
 * import { MuharrirError } from "@muharrir/core";
 *
 * export const codeOf = (error: unknown) =>
 *   error instanceof MuharrirError ? error.code : "unknown";
 * ```
 */
export class MuharrirError extends Error {
  /** Stable code for programmatic handling. */
  readonly code: MuharrirErrorCode;
  /** Optional structured, JSON-safe context (never contains document content). */
  readonly details: Readonly<Record<string, unknown>> | undefined;

  constructor(
    code: MuharrirErrorCode,
    message: string,
    details?: Readonly<Record<string, unknown>>,
    options?: { readonly cause?: unknown },
  ) {
    super(message, options);
    this.name = "MuharrirError";
    this.code = code;
    this.details = details;
  }
}

/** Exhaustiveness helper for discriminated unions. */
export function assertNever(value: never, what = "value"): never {
  throw new MuharrirError("E_INTERNAL", `Unhandled ${what}: ${JSON.stringify(value)}`);
}

/** Convert any thrown value into a `MuharrirError`, preserving the original as `cause`. */
export function toMuharrirError(
  error: unknown,
  fallback: MuharrirErrorCode = "E_INTERNAL",
): MuharrirError {
  if (error instanceof MuharrirError) return error;
  const message = error instanceof Error ? error.message : String(error);
  return new MuharrirError(fallback, message, undefined, { cause: error });
}
