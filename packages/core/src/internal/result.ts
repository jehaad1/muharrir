import type { MuharrirError } from "./errors.ts";

/** Success branch of {@link Result}. */
export interface Ok<T> {
  readonly ok: true;
  readonly value: T;
}
/** Failure branch of {@link Result}. */
export interface Err<E> {
  readonly ok: false;
  readonly error: E;
}
/** Expected failures are values; exceptions are reserved for programmer errors. */
export type Result<T, E = MuharrirError> = Ok<T> | Err<E>;

/** Wrap a success value. */
export function ok<T>(value: T): Ok<T> {
  return { ok: true, value };
}
/** Wrap a failure. */
export function err<E>(error: E): Err<E> {
  return { ok: false, error };
}
/**
 * Unwrap or throw the contained error (tests, scripts and top-level handlers only).
 * @example
 * ```tsx
 * import { importHtmlLossless, ok, unwrap } from "@muharrir/core";
 *
 * unwrap(ok(importHtmlLossless("<p>Hi</p>")));
 * ```
 */
export function unwrap<T>(result: Result<T, MuharrirError>): T {
  if (result.ok) return result.value;
  throw result.error;
}
