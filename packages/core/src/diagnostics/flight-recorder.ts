import { type Clock, systemClock } from "../internal/env.ts";
import type { JSONObject } from "../internal/json.ts";
import {
  EditorState,
  type ProseNode,
  type Schema,
  Step,
  type Transaction,
} from "../kernel/index.ts";

/** One recorded transaction. No text by default (privacy); steps only when `includeContent`. */
export interface FlightEntry {
  readonly n: number;
  readonly t: number;
  readonly source: string;
  readonly docSizeBefore: number;
  readonly docSizeAfter: number;
  readonly selection: { readonly from: number; readonly to: number };
  readonly stepCount: number;
  readonly stepTypes: readonly string[];
  readonly steps?: readonly JSONObject[];
}

/** Exported log (`editor.diagnostics.exportLog`). */
export interface FlightLog {
  readonly format: "muharrir-flight-log";
  readonly version: 1;
  readonly includesContent: boolean;
  /** Document at the start of the retained window (only with content). */
  readonly base?: JSONObject;
  readonly entries: readonly FlightEntry[];
}

/** Ring buffer of the last N transactions + deterministic replay (I7). */
export interface FlightRecorder {
  record(tr: Transaction, source: string, selection: { from: number; to: number }): void;
  export(options?: { includeContent?: boolean }): FlightLog;
  readonly size: number;
  clear(): void;
}

/** Options for the recorder. */
export interface FlightRecorderOptions {
  readonly capacity?: number;
  readonly clock?: Clock;
}

interface Internal {
  readonly entry: Omit<FlightEntry, "steps">;
  readonly before: ProseNode;
  readonly steps: readonly JSONObject[];
}

/** Create a recorder; stores immutable doc references (structurally shared, cheap) for replay bases. */
export function createFlightRecorder(options: FlightRecorderOptions = {}): FlightRecorder {
  const capacity = options.capacity ?? 200;
  const clock = options.clock ?? systemClock;
  const ring: Internal[] = [];
  let counter = 0;
  return {
    record(tr, source, selection) {
      if (!tr.docChanged) return;
      const steps = tr.steps.map((s) => s.toJSON() as JSONObject);
      ring.push({
        before: tr.before,
        steps,
        entry: {
          n: counter++,
          t: clock.now(),
          source,
          docSizeBefore: tr.before.content.size,
          docSizeAfter: tr.doc.content.size,
          selection,
          stepCount: steps.length,
          stepTypes: steps.map((s) => String(s["stepType"])),
        },
      });
      if (ring.length > capacity) ring.shift();
    },
    export(o) {
      const includeContent = o?.includeContent ?? false;
      const first = ring[0];
      return {
        format: "muharrir-flight-log",
        version: 1,
        includesContent: includeContent,
        ...(includeContent && first ? { base: first.before.toJSON() as JSONObject } : {}),
        entries: ring.map((r) => (includeContent ? { ...r.entry, steps: r.steps } : r.entry)),
      };
    },
    get size() {
      return ring.length;
    },
    clear() {
      ring.length = 0;
    },
  };
}

/** Result of replaying a log. */
export interface ReplayResult {
  readonly doc: JSONObject;
  /** `false` if a step failed or a recorded document size was not reproduced (non-determinism, I7). */
  readonly deterministic: boolean;
  readonly failedAt?: number;
}

/** Re-apply a content-bearing log to its base document; verifies sizes after every entry. */
export function replay(log: FlightLog, schema: Schema): ReplayResult {
  if (!log.includesContent || !log.base) {
    throw new Error("Replay needs a log exported with includeContent: true.");
  }
  let state = EditorState.create({ doc: schema.nodeFromJSON(log.base) });
  for (const entry of log.entries) {
    const tr = state.tr;
    for (const raw of entry.steps ?? []) {
      const result = tr.maybeStep(Step.fromJSON(schema, raw));
      if (result.failed)
        return { doc: state.doc.toJSON() as JSONObject, deterministic: false, failedAt: entry.n };
    }
    if (tr.doc.content.size !== entry.docSizeAfter) {
      return { doc: state.doc.toJSON() as JSONObject, deterministic: false, failedAt: entry.n };
    }
    state = state.apply(tr);
  }
  return { doc: state.doc.toJSON() as JSONObject, deterministic: true };
}
