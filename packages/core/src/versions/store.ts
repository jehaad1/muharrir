import { MuharrirError } from "../internal/errors.ts";
import type { JSONObject } from "../internal/json.ts";
import { err, ok, type Result } from "../internal/result.ts";
import { docHash } from "./diff.ts";

/** A saved snapshot of the document. */
export interface DocVersion {
  readonly id: string;
  readonly json: JSONObject;
  /** Human label ("Before launch"); `null` for automatic snapshots. */
  readonly label: string | null;
  readonly createdAt: number;
  readonly authorId: string | null;
  readonly hash: string;
}

/** The listing shape (no document body). */
export type DocVersionMeta = Omit<DocVersion, "json">;

/** Version history persistence (`docs/internals/collaboration.md §7`). Implement over Convex/REST or use {@link createMemoryVersionStore}. */
export interface VersionStore {
  list(): Promise<readonly DocVersionMeta[]>;
  get(id: string): Promise<DocVersion | null>;
  /** Store a snapshot; implementations may skip it when `hash` equals the latest version's (unlabeled saves only). */
  save(input: {
    json: JSONObject;
    label?: string | null;
    authorId?: string | null;
  }): Promise<DocVersion>;
  delete?(id: string): Promise<void>;
}

/**
 * An in-memory {@link VersionStore} (tests, demos, fallback). Newest first; unlabeled duplicates are skipped.
 * @example
 * ```tsx
 * import { createMemoryVersionStore, saveVersion } from "@muharrir/core";
 *
 * const store = createMemoryVersionStore();
 * await saveVersion(editor, store, { label: "Before review" });
 * ```
 */
export function createMemoryVersionStore(
  options: { clock?: () => number; max?: number } = {},
): VersionStore {
  const clock = options.clock ?? Date.now;
  const max = options.max ?? 200;
  let versions: DocVersion[] = [];
  let seq = 0;
  const meta = ({ json: _json, ...rest }: DocVersion): DocVersionMeta => rest;
  return {
    async list() {
      return versions.map(meta);
    },
    async get(id) {
      return versions.find((v) => v.id === id) ?? null;
    },
    async save({ json, label = null, authorId = null }) {
      const hash = docHash(json);
      const latest = versions[0];
      if (latest && latest.hash === hash && label === null) return latest;
      const version: DocVersion = {
        id: `v${(++seq).toString(36)}`,
        json,
        label,
        createdAt: clock(),
        authorId,
        hash,
      };
      versions = [version, ...versions].slice(0, max);
      return version;
    },
    async delete(id) {
      versions = versions.filter((v) => v.id !== id);
    },
  };
}

/** The part of an editor the helpers need (keeps this module free of the editor type). */
export interface VersionTarget {
  getJSON(options?: { compact?: boolean }): JSONObject;
  setContent(
    content: JSONObject,
    options?: { keepHistory?: boolean; emit?: boolean },
  ): Result<readonly unknown[]>;
}

/**
 * Snapshot the editor's current content.
 * @example
 * ```tsx
 * import { createMemoryVersionStore, restoreVersion, saveVersion } from "@muharrir/core";
 *
 * const store = createMemoryVersionStore();
 * const version = await saveVersion(editor, store);
 * await restoreVersion(editor, store, version.id);
 * ```
 */
export function saveVersion(
  editor: VersionTarget,
  store: VersionStore,
  options: { label?: string; authorId?: string } = {},
): Promise<DocVersion> {
  return store.save({
    json: editor.getJSON({ compact: false }),
    label: options.label ?? null,
    authorId: options.authorId ?? null,
  });
}

/**
 * Restore a version as ONE content-replacing transaction that keeps the undo history (Ctrl+Z returns to the
 * pre-restore state) and is safe under OT/Yjs. The current content is snapshotted first ("Before restore") so a
 * restore is never destructive.
 */
export async function restoreVersion(
  editor: VersionTarget,
  store: VersionStore,
  id: string,
  options: { authorId?: string; label?: string } = {},
): Promise<Result<DocVersion>> {
  const target = await store.get(id);
  if (!target) return err(new MuharrirError("E_NOT_FOUND", `Version ${id} does not exist.`));
  await saveVersion(editor, store, {
    label: options.label ?? "Before restore",
    ...(options.authorId ? { authorId: options.authorId } : {}),
  });
  const result = editor.setContent(target.json, { keepHistory: true, emit: true });
  return result.ok ? ok(target) : err(result.error);
}
