import type { Unsubscribe } from "../events/emitter.ts";
import { MuharrirError } from "../internal/errors.ts";
import type { JSONObject } from "../internal/json.ts";
import { hashJSON, hashString } from "./hash.ts";
import type { DocumentStore, LoadedDoc } from "./types.ts";

/** Options of {@link chunkedDocumentStore}. */
export interface ChunkedStoreOptions {
  /**
   * Largest serialized document (UTF-16 code units of its JSON) stored as one record; bigger ones are split into
   * chunks of at most this size. Default 900 000 (a safe margin under Convex's 1 MiB document limit).
   */
  readonly maxChunkChars?: number;
  /** Id of a chunk record (default `${id}#chunk:${saveId}:${index}`); must be valid for the inner store. */
  readonly chunkId?: (id: string, saveId: string, index: number) => string;
}

/** The record stored at the document's own id when the document is chunked. */
interface Pointer extends JSONObject {
  readonly $muharrirChunked: 1;
  readonly saveId: string;
  readonly count: number;
  readonly chars: number;
  /** Hash of the whole serialized document: checked after reassembly (EC-STO-24). */
  readonly hash: string;
  /** Hash of the document JSON itself (what `SaveResult.hash` reports). */
  readonly docHash: string;
}

const isPointer = (json: JSONObject): json is Pointer =>
  json["$muharrirChunked"] === 1 && typeof json["count"] === "number";

/** Split a string without cutting a surrogate pair. */
function split(text: string, size: number): string[] {
  const parts: string[] = [];
  for (let at = 0; at < text.length; ) {
    let end = Math.min(text.length, at + size);
    const last = text.charCodeAt(end - 1);
    if (end < text.length && last >= 0xd800 && last <= 0xdbff) end -= 1; // keep the pair together
    parts.push(text.slice(at, end));
    at = end;
  }
  return parts;
}

/**
 * Store documents that exceed a backend's record limit as **chunks plus a pointer** (EC-STO-24, EC-STO-19). A document
 * that fits is saved unchanged, so small documents and existing data are untouched. Larger ones are serialized once,
 * split, written as chunk records (keyed by `saveId`, so a retried save is idempotent), and only then does the pointer
 * replace the document with the host's compare-and-set — a crash in between leaves the previous version intact. A
 * load reassembles the chunks in parallel and verifies the hash across all of them (`E_SAVE_MISMATCH` when a chunk is
 * missing or altered). The chunks of the previous version are removed best-effort after a successful save.
 *
 * Needs an inner store that can `load`/`save` arbitrary ids (`delete` is used for clean-up when present).
 *
 * @example
 * const store = chunkedDocumentStore(convexDocumentStore, { maxChunkChars: 800_000 });
 * @since 1.0.0
 */
export function chunkedDocumentStore(
  inner: DocumentStore,
  options: ChunkedStoreOptions = {},
): DocumentStore {
  const size = Math.max(1000, options.maxChunkChars ?? 900_000);
  const chunkId =
    options.chunkId ?? ((id: string, saveId: string, i: number) => `${id}#chunk:${saveId}:${i}`);

  async function assemble(id: string, doc: LoadedDoc, signal?: AbortSignal): Promise<LoadedDoc> {
    if (!isPointer(doc.json)) return doc;
    const pointer = doc.json;
    const parts = await Promise.all(
      Array.from({ length: pointer.count }, async (_, i) => {
        const part = await inner.load(
          chunkId(id, pointer.saveId, i),
          signal ? { signal } : undefined,
        );
        return typeof part?.json["data"] === "string" ? part.json["data"] : null;
      }),
    );
    const text = parts.every((p): p is string => p !== null) ? parts.join("") : null;
    if (text === null || text.length !== pointer.chars || hashString(text) !== pointer.hash) {
      throw new MuharrirError(
        "E_SAVE_MISMATCH",
        `The chunks of "${id}" do not match their pointer (missing or altered).`,
        { hint: "Restore the document from a version or the journal.", id },
      );
    }
    return { ...doc, json: JSON.parse(text) as JSONObject }; // as-ok: written by save()
  }

  const dropChunks = async (id: string, pointer: Pointer): Promise<void> => {
    if (!inner.delete) return;
    await Promise.all(
      Array.from({ length: pointer.count }, (_, i) =>
        inner.delete?.(chunkId(id, pointer.saveId, i)).catch(() => undefined),
      ),
    );
  };

  return {
    ...inner,
    async load(id, ctx) {
      const doc = await inner.load(id, ctx);
      return doc ? assemble(id, doc, ctx?.signal) : null;
    },
    async save(id, json, o) {
      const text = JSON.stringify(json);
      if (text.length <= size) return inner.save(id, json, o); // fits: unchanged
      const before = o.baseVersion === null ? null : await inner.load(id);
      const parts = split(text, size);
      const written: number[] = [];
      for (const [i, data] of parts.entries()) {
        const res = await inner.save(
          chunkId(id, o.saveId, i),
          { type: "muharrir-chunk", index: i, data },
          {
            baseVersion: null,
            saveId: `${o.saveId}:${i}`,
            ...(o.signal ? { signal: o.signal } : {}),
          },
        );
        if (!res.ok && "error" in res) return res;
        written.push(i);
      }
      const pointer: Pointer = {
        $muharrirChunked: 1,
        saveId: o.saveId,
        count: parts.length,
        chars: text.length,
        hash: hashString(text),
        docHash: hashJSON(json),
      };
      const result = await inner.save(id, pointer, o);
      if (!result.ok) {
        // The pointer did not land (a conflict or an error): these chunks are unreachable.
        await dropChunks(id, pointer);
        if ("conflict" in result)
          return { ok: false, conflict: await assemble(id, result.conflict, o.signal) };
        return result;
      }
      if (before && isPointer(before.json)) await dropChunks(id, before.json);
      return { ok: true, version: result.version, hash: pointer.docHash };
    },
    ...(inner.subscribe
      ? {
          subscribe(id: string, cb: (doc: LoadedDoc) => void): Unsubscribe {
            return (
              inner.subscribe?.(id, (doc) => {
                if (!isPointer(doc.json)) return cb(doc);
                void assemble(id, doc).then(cb, () => undefined);
              }) ?? (() => undefined)
            );
          },
        }
      : {}),
    ...(inner.versions
      ? {
          versions: {
            list: (id: string) => inner.versions?.list(id) ?? Promise.resolve([]),
            async get(id: string, version: string) {
              const doc = (await inner.versions?.get(id, version)) ?? null;
              return doc ? assemble(id, doc) : null;
            },
          },
        }
      : {}),
  };
}
