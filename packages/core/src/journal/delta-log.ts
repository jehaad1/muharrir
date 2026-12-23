import type { Clock } from "../internal/env.ts";
import type { JSONObject, JSONValue } from "../internal/json.ts";
import { hashString } from "../stores/hash.ts";
import type { KeyValueStore } from "../stores/types.ts";
import {
  applyDelta,
  type Delta,
  diffDocument,
  isEmptyDelta,
  type Shape,
  shapeOf,
} from "./delta.ts";

/** Tuning of the delta journal (`journal.delta`). */
export interface DeltaOptions {
  /** Documents with fewer top-level blocks keep using whole snapshots (default 400). */
  readonly minBlocks?: number;
  /** A new base snapshot is written after this many deltas (default 100). */
  readonly maxDeltas?: number;
  /** …or when the deltas together outgrow this fraction of the base (default 0.6). */
  readonly compactRatio?: number;
}

/** A frame as stored: a base snapshot (`b`) or a delta (`d`) against the base with seq `base`. */
interface Frame {
  readonly v: 2;
  readonly k: "b" | "d";
  readonly seq: number;
  readonly at: number;
  /** For `d`: the seq of the base snapshot it applies to. For `b`: the number of delta slots. */
  readonly base: number;
  readonly baseVersion: string | null;
  readonly len: number;
  readonly check: string;
  readonly body: string;
}

/** What a replay found. */
export interface Replayed {
  readonly json: JSONObject;
  readonly seq: number;
  readonly at: number;
  readonly baseVersion: string | null;
  /** The base snapshot the deltas were applied to (the older, safer record). */
  readonly base: {
    readonly json: JSONObject;
    readonly seq: number;
    readonly at: number;
    readonly baseVersion: string | null;
  };
  readonly corrupt: number;
}

const BASE_SLOTS = 2;

function decodeFrame(value: JSONValue | null): Frame | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const f = value as unknown as Partial<Frame>; // as-ok: validated field by field below
  if (f.v !== 2 || (f.k !== "b" && f.k !== "d")) return null;
  if (typeof f.body !== "string" || typeof f.seq !== "number" || typeof f.base !== "number")
    return null;
  if (f.body.length !== f.len || hashString(f.body) !== f.check) return null; // torn or tampered
  return f as Frame; // as-ok: checked above
}

const parse = (body: string): unknown => {
  try {
    return JSON.parse(body);
  } catch {
    return null;
  }
};

/**
 * The delta half of the journal (EC-STO-16, EC-STO-19): a whole base snapshot every now and then and, between, one
 * small checksum-framed record per write holding only the top-level blocks that changed. A 50 000-block document that
 * gets a keystroke costs a few hundred bytes instead of tens of megabytes. Replay applies the deltas of the newest valid
 * base in order and stops at the first gap or damaged record (a torn tail), so the result is always a state the
 * document really had.
 *
 * Layout (keys of the journal's store): two base slots `…:b:0/1` (alternating, so a torn base can only damage the older
 * one) and a ring of delta slots `…:d:0..n-1` indexed by `seq − base.seq − 1`; a new base ends the epoch, so the ring
 * never wraps inside one.
 */
export interface DeltaLog {
  /** Does this document belong in the delta journal? */
  wants(json: JSONObject): boolean;
  /** Replay the newest base and its deltas (primes the write state); `null` when there is none. */
  read(): Promise<Replayed | null>;
  /**
   * Persist `json` as a delta (or a new base when due). `null` means "not applicable, use a whole snapshot"
   * (a block without an id); `unchanged` that nothing differs.
   */
  write(json: JSONObject, seq: number, baseVersion: string | null): Promise<DeltaWrite | null>;
  /** A whole-snapshot write happened (the seq sequence is no longer this log's): start over with a new base. */
  reset(): void;
  clear(): Promise<void>;
}

/** Outcome of {@link DeltaLog.write}. */
export type DeltaWrite =
  | { readonly ok: true; readonly seq: number; readonly hash: string }
  | { readonly ok: false; readonly reason: "too-large" | "unchanged" };

/** Create the delta log of one document (see the file comment for the layout). */
export function createDeltaLog(config: {
  readonly docId: string;
  readonly clock: Clock;
  readonly options: DeltaOptions;
  readonly maxBytes: number;
  readonly store: () => KeyValueStore;
  /** The store failed: switch to memory and tell the host. */
  readonly fail: (error: unknown) => void;
}): DeltaLog {
  const minBlocks = config.options.minBlocks ?? 400;
  const maxDeltas = Math.max(2, config.options.maxDeltas ?? 100);
  const ratio = config.options.compactRatio ?? 0.6;
  const bKey = (n: number): string => `journalx:${config.docId}:b:${n % BASE_SLOTS}`;
  const dKey = (n: number): string => `journalx:${config.docId}:d:${n}`;
  let shape: Shape | null = null;
  let baseSeq = -1;
  let baseLen = 0;
  let deltaLen = 0;
  let deltaCount = 0;
  let slots = maxDeltas;

  const put = async (key: string, frame: Frame): Promise<void> => {
    try {
      await config.store().set(key, frame as unknown as JSONValue); // as-ok: Frame is JSON-safe
    } catch (error) {
      config.fail(error);
      await config.store().set(key, frame as unknown as JSONValue); // as-ok: Frame is JSON-safe
    }
  };

  /** Read and replay; also primes the write state so the next write can be a delta. */
  async function read(): Promise<Replayed | null> {
    let corrupt = 0;
    const bases: { frame: Frame; json: JSONObject }[] = [];
    for (let n = 0; n < BASE_SLOTS; n++) {
      let raw: JSONValue | null = null;
      try {
        raw = await config.store().get<JSONValue>(bKey(n));
      } catch (error) {
        config.fail(error);
      }
      if (raw === null) continue;
      const frame = decodeFrame(raw);
      const json = frame?.k === "b" ? parse(frame.body) : null;
      if (frame && json && typeof json === "object" && !Array.isArray(json))
        bases.push({ frame, json: json as JSONObject }); // as-ok: checked above
      else corrupt += 1;
    }
    bases.sort((a, b) => b.frame.seq - a.frame.seq);
    const base = bases[0];
    if (!base) return null;
    const n = base.frame.base; // delta slots of that epoch
    const found = new Map<number, Frame>();
    for (let i = 0; i < n; i++) {
      let raw: JSONValue | null = null;
      try {
        raw = await config.store().get<JSONValue>(dKey(i));
      } catch (error) {
        config.fail(error);
      }
      if (raw === null) continue;
      const frame = decodeFrame(raw);
      if (frame?.k === "d" && frame.base === base.frame.seq) found.set(frame.seq, frame);
      else if (!frame) corrupt += 1;
      // a frame of an older epoch is simply stale: it is overwritten as the ring fills
    }
    let json = base.json;
    let last = base.frame;
    let deltas = 0;
    let bytes = 0;
    for (let seq = base.frame.seq + 1; ; seq++) {
      const frame = found.get(seq);
      if (!frame) break;
      const delta = parse(frame.body) as Delta | null;
      const next = delta ? applyDelta(json, delta) : null;
      if (!next) {
        corrupt += 1;
        break; // torn tail: everything after it is untrustworthy
      }
      json = next;
      last = frame;
      deltas += 1;
      bytes += frame.len;
    }
    baseSeq = base.frame.seq;
    baseLen = base.frame.len;
    deltaLen = bytes;
    deltaCount = deltas;
    slots = n;
    shape = shapeOf(json);
    return {
      json,
      seq: last.seq,
      at: last.at,
      baseVersion: last.baseVersion,
      base: {
        json: base.json,
        seq: base.frame.seq,
        at: base.frame.at,
        baseVersion: base.frame.baseVersion,
      },
      corrupt,
    };
  }

  async function writeBase(
    json: JSONObject,
    seq: number,
    baseVersion: string | null,
  ): Promise<DeltaWrite> {
    const body = JSON.stringify(json);
    if (body.length > config.maxBytes) return { ok: false, reason: "too-large" };
    const check = hashString(body);
    const frame: Frame = {
      v: 2,
      k: "b",
      seq,
      at: config.clock.now(),
      base: maxDeltas,
      baseVersion,
      len: body.length,
      check,
      body,
    };
    await put(bKey(seq), frame);
    const previousCount = deltaCount;
    baseSeq = seq;
    baseLen = body.length;
    deltaLen = 0;
    deltaCount = 0;
    slots = maxDeltas;
    shape = shapeOf(json);
    // The deltas of the finished epoch are dead weight now (their base is superseded): free them, best effort.
    for (let i = 0; i < previousCount; i++)
      await config
        .store()
        .delete(dKey(i))
        .catch(() => undefined);
    return { ok: true, seq, hash: check };
  }

  return {
    wants: (json: JSONObject): boolean =>
      Array.isArray(json["content"]) && json["content"].length >= minBlocks,
    read,
    async write(json: JSONObject, seq: number, baseVersion: string | null) {
      if (shape === null || baseSeq < 0) return writeBase(json, seq, baseVersion);
      const diff = diffDocument(shape, json);
      if (!diff) return null;
      if (isEmptyDelta(diff.delta)) return { ok: false, reason: "unchanged" };
      const body = JSON.stringify(diff.delta);
      if (
        deltaCount >= slots ||
        deltaLen + body.length > baseLen * ratio ||
        seq - baseSeq - 1 >= slots
      )
        return writeBase(json, seq, baseVersion); // compaction: the deltas outgrew their base
      const frame: Frame = {
        v: 2,
        k: "d",
        seq,
        at: config.clock.now(),
        base: baseSeq,
        baseVersion,
        len: body.length,
        check: hashString(body),
        body,
      };
      await put(dKey(seq - baseSeq - 1), frame);
      deltaLen += body.length;
      deltaCount += 1;
      shape = diff.shape;
      return { ok: true, seq, hash: frame.check };
    },
    reset(): void {
      shape = null;
      baseSeq = -1;
    },
    async clear(): Promise<void> {
      for (let n = 0; n < BASE_SLOTS; n++)
        await config
          .store()
          .delete(bKey(n))
          .catch(() => undefined);
      for (let i = 0; i < Math.max(slots, maxDeltas); i++)
        await config
          .store()
          .delete(dKey(i))
          .catch(() => undefined);
      shape = null;
      baseSeq = -1;
      deltaCount = 0;
      deltaLen = 0;
    },
  };
}
