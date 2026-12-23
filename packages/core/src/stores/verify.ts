import { MuharrirError } from "../internal/errors.ts";
import { hashJSON } from "./hash.ts";
import type { DocumentStore } from "./types.ts";

/** What {@link verifiedDocumentStore} reports when the store answers with a hash that is not the one it was sent. */
export interface SaveMismatch {
  readonly id: string;
  /** Hash of the document that was sent. */
  readonly sent: string;
  /** Hash the store reported (or, in paranoid mode, the hash of what it returns when loaded again). */
  readonly received: string;
  /** 1 = first attempt, 2 = the retry. */
  readonly attempt: number;
}

/** Options of {@link verifiedDocumentStore}. */
export interface VerifiedStoreOptions {
  /** Also load the document back after every save and compare its hash (slower, catches stores that lie). */
  readonly paranoid?: boolean;
  /** Called for every mismatch (alerting). */
  readonly onMismatch?: (info: SaveMismatch) => void;
}

/**
 * Wrap a {@link DocumentStore} so a save the store acknowledges with the wrong content hash is never taken for a
 * success: it is retried once (same `saveId`), reported through `onMismatch`, and then fails with `E_SAVE_MISMATCH`.
 *
 * @example
 * const store = verifiedDocumentStore(convexStore, { onMismatch: (m) => alert(m) });
 * @since 1.0.0
 */
export function verifiedDocumentStore(
  inner: DocumentStore,
  options: VerifiedStoreOptions = {},
): DocumentStore {
  return {
    ...inner,
    async save(id, json, saveOptions) {
      const sent = hashJSON(json);
      let received = sent;
      for (let attempt = 1; attempt <= 2; attempt++) {
        const result = await inner.save(id, json, saveOptions);
        if (!result.ok) return result;
        received = result.hash;
        if (options.paranoid) {
          const back = await inner.load(
            id,
            saveOptions.signal ? { signal: saveOptions.signal } : undefined,
          );
          received = back ? hashJSON(back.json) : "missing";
        }
        if (received === sent) return result;
        options.onMismatch?.({ id, sent, received, attempt });
      }
      return {
        ok: false,
        error: new MuharrirError(
          "E_SAVE_MISMATCH",
          "The store acknowledged a different document than the one sent.",
          {
            hint: "Check the store's serialization (key order, dropped fields, size limits).",
            id,
            sent,
            received,
          },
        ),
      };
    },
  };
}
