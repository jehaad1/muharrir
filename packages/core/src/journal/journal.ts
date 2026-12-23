import { type Clock, systemClock } from "../internal/env.ts";
import type { JSONObject, JSONValue } from "../internal/json.ts";
import { hashString } from "../stores/hash.ts";
import { memoryKeyValue } from "../stores/memory.ts";
import type { KeyValueStore } from "../stores/types.ts";
import { createDeltaLog, type DeltaOptions } from "./delta-log.ts";

/** One write-ahead snapshot (`docs/internals/stores.md §4`). */
export interface JournalRecord {
  /** Monotonic sequence number (newest wins). */
  readonly seq: number;
  /** Epoch ms of the snapshot. */
  readonly at: number;
  /** Version of the saved document the snapshot was based on (host-defined), if known. */
  readonly baseVersion: string | null;
  /** Hash of the snapshot body (also its identity for "is this different from what I loaded?"). */
  readonly hash: string;
  readonly json: JSONObject;
}

/** Options of {@link createJournal}. */
export interface JournalOptions {
  readonly store: KeyValueStore;
  /** Document identity: records are namespaced per document. */
  readonly docId: string;
  readonly clock?: Clock;
  /** Largest snapshot body kept (characters, default 50 M). Larger snapshots are skipped with `too-large`. */
  readonly maxBytes?: number;
  /** Records older than this are ignored and removed (default 14 days). */
  readonly maxAgeDays?: number;
  /** Rotating slots (default 3): a torn write can only damage the oldest. */
  readonly slots?: number;
  /** The store failed (quota, blocked, evicted): the journal continues in memory and tells the host once. */
  readonly onDegraded?: (error: unknown) => void;
  /**
   * Large documents are journaled as one base snapshot plus small deltas of the top-level blocks that changed
   * (EC-STO-16/19), so a keystroke in a 50 000-block document writes bytes instead of megabytes. `false` always writes
   * whole snapshots. Default: deltas from 400 top-level blocks.
   */
  readonly delta?: false | DeltaOptions;
}

/** Result of {@link Journal.write}. */
export type JournalWrite =
  | { readonly ok: true; readonly seq: number; readonly hash: string }
  | { readonly ok: false; readonly reason: "too-large" | "unchanged" };

/** The write-ahead journal of one document. */
export interface Journal {
  write(json: JSONObject, baseVersion?: string | null): Promise<JournalWrite>;
  /** Valid records, newest first (torn/corrupt records are ignored). */
  list(): Promise<readonly JournalRecord[]>;
  latest(): Promise<JournalRecord | null>;
  /** Remove every record (after a successful save, or on "Dismiss"). */
  clear(): Promise<void>;
  /** True once the backing store failed and records only live in memory. */
  readonly degraded: boolean;
  /**
   * What the last scan skipped: `corrupt` records (torn/tampered, never restored) and `newer` records written by a
   * newer version of the library (kept untouched, never restored here, so a rollback cannot destroy them).
   */
  report(): { readonly corrupt: number; readonly newer: number };
}

/** The framed on-store form: the body is a string so its length and checksum can be verified on read. */
interface Frame {
  readonly v: 1;
  readonly seq: number;
  readonly at: number;
  readonly base: string | null;
  readonly len: number;
  readonly check: string;
  readonly body: string;
}

const DAY_MS = 86_400_000;

function decode(value: JSONValue | null): JournalRecord | "newer" | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const f = value as unknown as Partial<Frame>; // as-ok: validated field by field below
  if (typeof f.v === "number" && f.v > 1) return "newer";
  if (f.v !== 1 || typeof f.body !== "string" || typeof f.seq !== "number") return null;
  if (f.body.length !== f.len || hashString(f.body) !== f.check) return null; // torn or tampered
  try {
    const json: unknown = JSON.parse(f.body);
    if (!json || typeof json !== "object" || Array.isArray(json)) return null;
    return {
      seq: f.seq,
      at: typeof f.at === "number" ? f.at : 0,
      baseVersion: typeof f.base === "string" ? f.base : null,
      hash: f.check,
      json: json as JSONObject, // as-ok: object checked above; content is validated again on restore
    };
  } catch {
    return null;
  }
}

/**
 * Create a journal over any {@link KeyValueStore}. Snapshots rotate through `slots` keys with a monotonically
 * increasing `seq`; every record is length- and checksum-framed, so a torn write is skipped instead of restored.
 * Quota/eviction errors degrade to memory (reported once through `onDegraded`) and never throw to the editor.
 */
export function createJournal(options: JournalOptions): Journal {
  const clock = options.clock ?? systemClock;
  const slots = Math.max(2, options.slots ?? 3);
  const maxBody = options.maxBytes ?? 50 * 1024 * 1024;
  const maxAge = (options.maxAgeDays ?? 14) * DAY_MS;
  const memory = memoryKeyValue(clock);
  let store: KeyValueStore = options.store;
  let degraded = false;
  let seq = -1;
  let lastHash: string | null = null;
  let scan = { corrupt: 0, newer: 0 };
  let ready: Promise<void> | null = null;
  const key = (slot: number): string => `journal:${options.docId}:${slot}`;

  const fail = (error: unknown): void => {
    if (!degraded) options.onDegraded?.(error);
    degraded = true;
    store = memory;
  };
  const log =
    options.delta === false
      ? null
      : createDeltaLog({
          docId: options.docId,
          clock,
          options: options.delta ?? {},
          maxBytes: maxBody,
          store: () => store,
          fail,
        });
  const readAll = async (): Promise<JournalRecord[]> => {
    const out: JournalRecord[] = [];
    const found = { corrupt: 0, newer: 0 };
    for (let slot = 0; slot < slots; slot++) {
      try {
        const raw = await store.get<JSONValue>(key(slot));
        const record = decode(raw);
        if (record === "newer") found.newer += 1;
        else if (record === null && raw !== null) found.corrupt += 1;
        else if (record && clock.now() - record.at <= maxAge) out.push(record);
        else if (record) await store.delete(key(slot));
      } catch (error) {
        fail(error);
      }
    }
    const replay = (await log?.read()) ?? null;
    if (replay) {
      found.corrupt += replay.corrupt;
      if (clock.now() - replay.at <= maxAge) {
        const record = (r: {
          json: JSONObject;
          seq: number;
          at: number;
          baseVersion: string | null;
        }) => ({
          seq: r.seq,
          at: r.at,
          baseVersion: r.baseVersion,
          hash: hashString(JSON.stringify(r.json)),
          json: r.json,
        });
        out.push(record(replay));
        // The base snapshot the deltas were applied to is the safe fallback if the newest state is refused.
        if (replay.base.seq !== replay.seq) out.push(record(replay.base));
      } else await log?.clear();
    }
    scan = found;
    return out.sort((a, b) => b.seq - a.seq);
  };
  const init = (): Promise<void> =>
    (ready ??= readAll().then((records) => {
      seq = records[0]?.seq ?? -1;
      lastHash = records[0]?.hash ?? null;
    }));

  return {
    get degraded() {
      return degraded;
    },
    report: () => scan,
    async write(json, baseVersion = null) {
      await init();
      if (log?.wants(json)) {
        const written = await log.write(json, seq + 1, baseVersion);
        if (written?.ok) {
          seq = written.seq;
          lastHash = null; // the next whole-snapshot comparison starts fresh
        }
        if (written) return written;
      }
      log?.reset(); // a whole snapshot follows: the delta chain restarts from a new base
      const body = JSON.stringify(json);
      if (body.length > maxBody) return { ok: false, reason: "too-large" };
      const check = hashString(body);
      if (check === lastHash) return { ok: false, reason: "unchanged" };
      const next = seq + 1;
      const frame: Frame = {
        v: 1,
        seq: next,
        at: clock.now(),
        base: baseVersion,
        len: body.length,
        check,
        body,
      };
      try {
        await store.set(key(next % slots), frame as unknown as JSONValue); // as-ok: Frame is JSON-safe
      } catch (error) {
        fail(error);
        await store.set(key(next % slots), frame as unknown as JSONValue); // as-ok: Frame is JSON-safe
      }
      seq = next;
      lastHash = check;
      return { ok: true, seq: next, hash: check };
    },
    async list() {
      await init();
      return readAll();
    },
    async latest() {
      return (await this.list())[0] ?? null;
    },
    async clear() {
      await init();
      for (let slot = 0; slot < slots; slot++) {
        try {
          await store.delete(key(slot));
        } catch (error) {
          fail(error);
        }
      }
      await log?.clear();
      lastHash = null;
    },
  };
}
